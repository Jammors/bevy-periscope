import { useEffect, useRef, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import { longestIdChars, NAME_COMPONENT, type QueryRow } from '@/brp/world'
import type { Query } from '@/query/model'
import { listMatches, loadRows, type MatchList, nextPollDelay } from '@/query/run'
import { paginate } from '@/lib/paginate'
import { type NameOrder, sortByName } from '@/lib/sortByName'

export type QueryResults = {
  rows: QueryRow[]
  total: number
  page: number
  pageCount: number
  durationMs: number
  /** The longest ID among every match, so the Entity column fits on every page. */
  idChars: number
  /** Time until the next live refresh, or undefined when live refresh is off. */
  pollDelayMs?: number
}

/** Sorts rows by their Name, keeping the query's own order among equal names. */
function byName(rows: QueryRow[], order: NameOrder) {
  if (order === 'none') {
    return rows
  }
  const named = rows.map((row) => {
    const name = row.components[NAME_COMPONENT]
    return { row, name: typeof name === 'string' ? name : undefined }
  })
  return sortByName(named, order).map(({ row }) => row)
}

type State = { results?: QueryResults; error?: string; loading: boolean }

type Options = {
  client: BrpClient
  query?: Query
  page: number
  nameOrder: NameOrder
  intervalMs: number
  run: number
}

/**
 * Runs `query`, keeping one page of results loaded. Each live refresh starts
 * only after the last one finishes, so slow queries can't pile up. Changing page
 * reuses the match list, so it doesn't stall the app with another query.
 */
export function useQueryResults({ client, query, page, nameOrder, intervalMs, run }: Options) {
  const [state, setState] = useState<State>({ loading: false })
  const cached = useRef<{ query: Query; run: number; list: MatchList }>(undefined)

  useEffect(() => {
    if (!query) {
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function refresh(reuse?: MatchList) {
      setState((current) => ({ ...current, loading: true }))
      try {
        const list = reuse ?? (await listMatches(client, query!))
        cached.current = { query: query!, run, list }

        const paged = paginate(byName(list.rows, nameOrder), page)
        const rows = list.hasValues ? paged.rows : await loadRows(client, query!, paged.rows)
        if (cancelled) {
          return
        }
        const pollDelayMs =
          intervalMs > 0 ? nextPollDelay(intervalMs, list.durationMs) : undefined
        setState({
          loading: false,
          results: {
            rows,
            total: list.rows.length,
            page: paged.page,
            pageCount: paged.pageCount,
            durationMs: list.durationMs,
            idChars: longestIdChars(list.rows.map(({ entity }) => entity)),
            pollDelayMs,
          },
        })
        if (pollDelayMs !== undefined) {
          timer = setTimeout(refresh, pollDelayMs)
        }
      } catch (error) {
        if (!cancelled) {
          setState({ loading: false, error: String(error) })
        }
      }
    }

    const { current } = cached
    const canReuse = current?.query === query && current.run === run
    void refresh(canReuse ? current.list : undefined)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [client, query, page, nameOrder, intervalMs, run])

  return state
}
