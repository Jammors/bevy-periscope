import { useEffect, useRef, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import type { Registry } from '@/schema/registry'
import { longestIdChars, longestNameChars, NAME_COMPONENT, type QueryRow } from '@/brp/world'
import type { Query } from '@/query/model'
import { byName, listMatches, loadRows, type MatchList, nextPollDelay } from '@/query/run'
import { paginate } from '@/lib/paginate'
import { isTimeout } from '@/lib/useLoad'
import type { NameOrder } from '@/lib/sortByName'

export type QueryResults = {
  /** The query these are the results of, which can trail the one asked for while it loads. */
  query: Query
  rows: QueryRow[]
  total: number
  page: number
  pageCount: number
  durationMs: number
  /** The longest ID among every match, so the Entity column fits on every page. */
  idChars: number
  /** The longest name among every match, within limits, so the Name column fits too. */
  nameChars: number
  /** Time until the next live refresh, or undefined when live refresh is off. */
  pollDelayMs?: number
}

function nameOf(components: Record<string, unknown>) {
  const name = components[NAME_COMPONENT]
  return typeof name === 'string' ? name : undefined
}

type State = { results?: QueryResults; error?: string; loading: boolean }

/**
 * How long until a failed live query runs again, if it should. A timeout only means the app
 * was busy, so live refresh carries on once it answers again.
 */
export function retryDelay(error: unknown, intervalMs: number): number | undefined {
  return isTimeout(error) && intervalMs > 0 ? intervalMs : undefined
}

/**
 * What a failed run shows: the error, or, when a live refresh of the same results timed out,
 * those results. `refreshing` is false for a new query, page or run, since the results still
 * showing then belong to the one before.
 */
export function failedState(current: State, error: unknown, refreshing: boolean): State {
  if (isTimeout(error) && refreshing && current.results) {
    return { loading: false, results: current.results }
  }
  return { loading: false, error: String(error) }
}

type Options = {
  client: BrpClient
  registry: Registry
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
export function useQueryResults({ client, registry, query, page, nameOrder, intervalMs, run }: Options) {
  const [state, setState] = useState<State>({ loading: false })
  const cached = useRef<{ query: Query; run: number; list: MatchList }>(undefined)

  useEffect(() => {
    if (!query) {
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // Whether this query, page and run have shown results yet, so a later failure is a refresh's.
    let shown = false

    async function refresh(reuse?: MatchList) {
      setState((current) => ({ ...current, loading: true }))
      try {
        const list = reuse ?? (await listMatches(client, registry, query!))
        cached.current = { query: query!, run, list }

        const paged = paginate(byName(list.rows, nameOrder), page)
        const rows = list.hasValues ? paged.rows : await loadRows(client, registry, query!, paged.rows)
        if (cancelled) {
          return
        }
        const pollDelayMs =
          intervalMs > 0 ? nextPollDelay(intervalMs, list.durationMs) : undefined
        setState({
          loading: false,
          results: {
            query: query!,
            rows,
            total: list.rows.length,
            page: paged.page,
            pageCount: paged.pageCount,
            durationMs: list.durationMs,
            idChars: longestIdChars(list.rows.map(({ entity }) => entity)),
            nameChars: longestNameChars(list.rows.map(({ components }) => nameOf(components))),
            pollDelayMs,
          },
        })
        shown = true
        if (pollDelayMs !== undefined) {
          timer = setTimeout(refresh, pollDelayMs)
        }
      } catch (error) {
        if (!cancelled) {
          setState((current) => failedState(current, error, shown))
          const delay = retryDelay(error, intervalMs)
          if (delay !== undefined) {
            timer = setTimeout(refresh, delay)
          }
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
  }, [client, registry, query, page, nameOrder, intervalMs, run])

  return state
}
