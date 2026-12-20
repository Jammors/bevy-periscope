import type { BrpClient } from '@/brp/client'
import { type EntityDetails, NAME_COMPONENT, type QueryRow } from '@/brp/world'
import { columnsOf, matchesFilter, needsAllValues, type Query, sortRows } from '@/query/model'
import type { Registry } from '@/schema/registry'
import { type NameOrder, sortByName } from '@/lib/sortByName'

/**
 * Large queries freeze the app while they run, for about half of the request
 * time. Live queries therefore wait this many times longer than the last query
 * took, which keeps the app free for about 95% of the time.
 */
const STALL_BACKOFF = 20

export type MatchList = {
  rows: QueryRow[]
  /** Whether `rows` already hold their column values. */
  hasValues: boolean
  durationMs: number
}

/**
 * Finds the rows matching a query. Only fetches values if it needs all of them, or
 * `withValues` asks for them, but always fetches names, which are short, so results
 * can show and sort by them.
 */
export async function listMatches(
  client: BrpClient,
  registry: Registry,
  query: Query,
  withValues = false,
): Promise<MatchList> {
  const hasValues = withValues || needsAllValues(query)
  const started = performance.now()
  const found = await client.call<QueryRow[]>('world.query', {
    data: { option: [...new Set([NAME_COMPONENT, ...(hasValues ? fieldsToFetch(query, registry) : [])])] },
    filter: { with: query.with, without: query.without },
  })
  const durationMs = performance.now() - started

  const filtered = found.filter((row) => query.filters.every((f) => matchesFilter(row, f)))
  const rows = query.sort ? sortRows(filtered, query.sort) : filtered
  return { rows, hasValues, durationMs }
}

function fieldsToFetch(query: Query, registry: Registry) {
  const fields = [...columnsOf(query, registry), ...query.filters.map((filter) => filter.component)]
  if (query.sort) {
    fields.push(query.sort.component)
  }
  return [...new Set(fields)]
}

/** Fills in column values for one page of rows, without stalling the app. */
export async function loadRows(client: BrpClient, registry: Registry, query: Query, rows: QueryRow[]) {
  const columns = columnsOf(query, registry)
  if (columns.length === 0) {
    return rows
  }
  const results = await client.callAll<EntityDetails>(
    'world.get_components',
    rows.map(({ entity }) => ({ entity, components: columns })),
  )
  // An entity despawned since the match list was fetched keeps its empty row.
  return rows.map((row, i) => {
    const result = results[i]
    // Merged, so the name fetched with the match list stays.
    return result.ok ? { ...row, components: { ...row.components, ...result.value.components } } : row
  })
}

export function nextPollDelay(intervalMs: number, durationMs: number) {
  return Math.max(intervalMs, durationMs * STALL_BACKOFF)
}

/** Sorts rows by their Name, keeping the query's own order among equal names. */
export function byName(rows: QueryRow[], order: NameOrder) {
  if (order === 'none') {
    return rows
  }
  const named = rows.map((row) => {
    const name = row.components[NAME_COMPONENT]
    return { row, name: typeof name === 'string' ? name : undefined }
  })
  return sortByName(named, order).map(({ row }) => row)
}
