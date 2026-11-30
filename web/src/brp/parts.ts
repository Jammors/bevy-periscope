import type { BrpClient, CallResult } from '@/brp/client'
import type { EntityId, QueryRow } from '@/brp/world'
import type { Registry } from '@/schema/registry'

/**
 * A query that returns more entities than this is read in parts. BRP serializes every value
 * a query returns within one frame, so at 50,000 entities one read of positions and names
 * paused the app for 150ms. Below this, a part would save less than it costs.
 */
export const SPLIT_ROWS = 15_000
/** Roughly how many entities each part should return, until there would be more than `MAX_PARTS`. */
export const ROWS_PER_PART = 12_500
/**
 * At most this many parts, so a huge world isn't read in dozens of round trips. Each is
 * answered on its own frame, and a large app's frames are long anyway: at 250,000 entities
 * the fixture took about 60ms each.
 */
export const MAX_PARTS = 10
/** How many sampled entities to plan from per part. More gives even parts, but each costs a request. */
const SAMPLES_PER_PART = 6
/**
 * The browser sends about six requests to one server at a time, and each waits for one of
 * the app's frames. 126 samples at 250,000 entities took 1.25s, so this keeps it to five rounds.
 */
export const MAX_SAMPLES = 30

export type QueryFilter = { with?: string[]; without?: string[] }
export type QueryParams = {
  data: { components?: string[]; option?: string[] | 'all'; has?: string[] }
  filter?: QueryFilter
}

/** One part: the components it adds to the query's filter. */
export type Part = { with: string[]; without: string[] }

/** What a plan is made from: how many entities match, and a few of their component lists. */
type Survey = { total: number; samples: string[][]; candidates: Set<string> }
/** `shares` counts the sampled entities in each part, as a guess at its size. */
type Plan = { parts: Part[]; shares: number[]; total: number; samples: number }

const surveys = new WeakMap<BrpClient, Map<string, Survey>>()
const plans = new WeakMap<BrpClient, Map<string, Plan>>()
/** IDs a caller has just read, by `matchKey`, with when they were read. */
const remembered = new WeakMap<BrpClient, Map<string, { ids: QueryRow[]; at: number }>>()

/** How long remembered IDs stand in for reading them again. */
export const REMEMBER_MS = 5_000

function cacheFor<T>(caches: WeakMap<BrpClient, Map<string, T>>, client: BrpClient) {
  let map = caches.get(client)
  if (!map) {
    map = new Map()
    caches.set(client, map)
  }
  return map
}

/** Whether an entity with `components` falls in a part. */
function inPart(components: string[], part: Part) {
  return part.with.every((c) => components.includes(c)) && !part.without.some((c) => components.includes(c))
}

/**
 * Splits sampled entities into `count` groups of about the same size, using components that
 * some of them have and others don't: those with a component, and those without it. The
 * parts never overlap and together cover every entity, whatever the sample was, so a poor
 * sample only makes the parts uneven. A group whose samples all have the same components
 * can't be split, and stays one part.
 */
export function planParts(
  samples: string[][],
  count: number,
  candidates: Set<string>,
  base: Part = { with: [], without: [] },
): Part[] {
  const split = (group: string[][], parts: number, at: Part): Part[] => {
    if (parts <= 1 || group.length < 2) {
      return [at]
    }
    const left = Math.floor(parts / 2)
    const goal = left / parts
    const seen = new Map<string, number>()
    for (const components of group) {
      for (const component of components) {
        if (candidates.has(component)) seen.set(component, (seen.get(component) ?? 0) + 1)
      }
    }
    let best: string | undefined
    let bestGap = Infinity
    for (const [component, holders] of [...seen].toSorted((a, b) => a[0].localeCompare(b[0]))) {
      if (holders === group.length) continue
      const gap = Math.abs(holders / group.length - goal)
      if (gap < bestGap) {
        best = component
        bestGap = gap
      }
    }
    if (best === undefined) {
      return [at]
    }
    const chosen = best
    const holding = group.filter((components) => components.includes(chosen))
    const lacking = group.filter((components) => !components.includes(chosen))
    // Each side gets parts in proportion to its share of the sample, at least one.
    const leftParts = Math.min(parts - 1, Math.max(1, Math.round((parts * holding.length) / group.length)))
    return [
      ...split(holding, leftParts, { with: [...at.with, chosen], without: at.without }),
      ...split(lacking, parts - leftParts, { with: at.with, without: [...at.without, chosen] }),
    ]
  }
  return split(samples, count, base)
}

/**
 * Parts that cover only the entities with at least one of `own`. BRP's filters can't say
 * "any of", so it's a chain that never overlaps: those with the first, those with the
 * second but not the first, and so on. A link the sample says is large is split again.
 */
export function planOwnParts(samples: string[][], total: number, own: string[], candidates: Set<string>): Part[] {
  const held = (component: string) => samples.filter((components) => components.includes(component)).length
  // The most common first, so the later links, which exclude it, come out small.
  const order = own.toSorted((a, b) => held(b) - held(a) || a.localeCompare(b))
  return order.flatMap((component, i) => {
    const base = { with: [component], without: order.slice(0, i) }
    const group = samples.filter((components) => inPart(components, base))
    const estimate = samples.length > 0 ? (total * group.length) / samples.length : 0
    if (estimate <= SPLIT_ROWS) return [base]
    const count = Math.min(MAX_PARTS, Math.ceil(estimate / ROWS_PER_PART))
    const rest = new Set([...candidates].filter((candidate) => !order.slice(0, i + 1).includes(candidate)))
    return planParts(group, count, rest, base)
  })
}

/** Picks up to `max` items spread evenly through `items`. */
function spread<T>(items: T[], max: number) {
  if (items.length <= max) return items
  return Array.from({ length: max }, (_, i) => items[Math.floor(((i + 0.5) * items.length) / max)])
}

/** The components of up to `max` entities picked evenly from `entities`, one request each. */
export async function sampleComponents(client: BrpClient, entities: EntityId[], max: number) {
  const lists = await client.callAll<string[]>(
    'world.list_components',
    spread(entities, max).map((entity) => ({ entity })),
  )
  return lists.flatMap((list) => (list.ok ? [list.value] : []))
}

function withPart(params: QueryParams, part: Part): QueryParams {
  const filter = {
    with: [...(params.filter?.with ?? []), ...part.with],
    without: [...(params.filter?.without ?? []), ...part.without],
  }
  return { ...params, filter }
}

/** The components every matching entity has, from the filter and the components asked for. */
function required(params: QueryParams) {
  return [...new Set([...(params.filter?.with ?? []), ...(params.data.components ?? [])])].toSorted()
}

/**
 * Which entities a query matches, apart from what it reads: two queries that match the same
 * entities share a survey and parts, whatever data they ask for.
 */
function matchKey(params: QueryParams) {
  return JSON.stringify({ with: required(params), without: (params.filter?.without ?? []).toSorted() })
}

/**
 * Keeps the IDs of the entities `params` matches, just read by the caller, so the next survey
 * of the same entities uses them instead of reading them again. On a large world that read
 * returns megabytes. They're used once, and only within `REMEMBER_MS`.
 */
export function rememberMatching(client: BrpClient, params: QueryParams, ids: QueryRow[]) {
  const cache = cacheFor(remembered, client)
  const now = Date.now()
  for (const [key, { at }] of cache) {
    if (now - at >= REMEMBER_MS) cache.delete(key)
  }
  cache.set(matchKey(params), { ids, at: now })
}

/** Remembered IDs for `key`, if still fresh, which can then not be taken again. */
function takeRemembered(client: BrpClient, key: string) {
  const cache = cacheFor(remembered, client)
  const entry = cache.get(key)
  cache.delete(key)
  return entry && Date.now() - entry.at < REMEMBER_MS ? entry.ids : undefined
}

/** Counts the matching entities, and on a large world samples a few of them. */
async function survey(client: BrpClient, registry: Registry, params: QueryParams): Promise<Survey> {
  const cache = cacheFor(surveys, client)
  const key = matchKey(params)
  const cached = cache.get(key)
  if (cached) return cached
  const needed = required(params)
  // Only IDs, which costs the app about a seventh of reading values.
  const ids =
    takeRemembered(client, key) ??
    (await client.call<QueryRow[]>('world.query', {
      data: {},
      filter: { with: needed, without: params.filter?.without ?? [] },
    }))
  let samples: string[][] = []
  if (ids.length > SPLIT_ROWS) {
    const count = Math.min(MAX_PARTS, Math.ceil(ids.length / ROWS_PER_PART))
    samples = await sampleComponents(
      client,
      ids.map(({ entity }) => entity),
      Math.min(MAX_SAMPLES, count * SAMPLES_PER_PART),
    )
  }
  // A filter on a type the registry doesn't have fails the whole query.
  const known = new Set(Object.keys(registry))
  const taken = new Set(needed)
  const candidates = new Set(samples.flat().filter((component) => known.has(component) && !taken.has(component)))
  const result = { total: ids.length, samples, candidates }
  cache.set(key, result)
  return result
}

/**
 * About how many entity IDs to ask the app for in one frame. At 50,000 entities, a query
 * returning every ID paused the app for about 22ms. Larger rounds load a little faster, but
 * share a frame badly with other reads: with rounds of 50,000, the Spatial legend, loaded
 * while Spatial still read names, made an 82ms frame, against 44ms with these.
 */
export const IDS_PER_ROUND = 20_000

/** Which entities have a component: those listed, or, when `lacking`, all but those listed. */
export type EachResult = { ok: true; ids: EntityId[]; lacking: boolean } | { ok: false }

export type EachOptions = {
  /** Hears each component's result as it arrives, by its index in `components`. */
  onEach?: (result: EachResult, index: number) => void
  /**
   * How many entities the query matches now, when the caller knows. A survey from an
   * earlier load is taken again if this differs from it by more than `RESURVEY_CHANGE`.
   */
  total?: number
}

/** How far a world's size can drift from its survey before `readEach` samples it again. */
export const RESURVEY_CHANGE = 0.25

/** Whether a survey no longer describes a world that now has `total` matching entities. */
function outdated(survey: Survey, total: number) {
  const sampled = survey.total > SPLIT_ROWS
  return sampled !== total > SPLIT_ROWS || Math.abs(total - survey.total) > RESURVEY_CHANGE * survey.total
}

/**
 * Finds, for each of `components`, which of the entities `params` matches have it, reading
 * only IDs. For a component the survey's sample says most of them have, it asks for those
 * without it instead, so no reply holds more than about half of them. The queries go in
 * rounds of about `IDS_PER_ROUND` expected IDs, smallest first, so the many components few
 * entities have share a frame and large ones go alone.
 */
export async function readEach(
  client: BrpClient,
  registry: Registry,
  params: QueryParams,
  components: string[],
  { onEach, total: now }: EachOptions = {},
): Promise<EachResult[]> {
  const cached = cacheFor(surveys, client).get(matchKey(params))
  if (cached && now !== undefined && outdated(cached, now)) {
    cacheFor(surveys, client).delete(matchKey(params))
  }
  const { total, samples } = await survey(client, registry, params)
  const base = { with: required(params), without: params.filter?.without ?? [] }
  const plan = components.map((component) => {
    if (samples.length === 0) {
      // A small world isn't sampled, and each query may return any of it.
      return { lacking: false, expected: total }
    }
    const share = samples.filter((sample) => sample.includes(component)).length / samples.length
    const lacking = share > 0.5
    // One in none of the samples is likely rare, though not certainly absent.
    const floor = total / (2 * (samples.length + 1))
    return { lacking, expected: Math.max(floor, (lacking ? 1 - share : share) * total) }
  })
  const queries = components.map((component, i) => ({
    data: {},
    filter: plan[i].lacking
      ? { with: base.with, without: [...base.without, component] }
      : { with: [...base.with, component], without: base.without },
  }))

  const results: EachResult[] = Array.from({ length: components.length })
  const order = components.map((_, i) => i).sort((a, b) => plan[a].expected - plan[b].expected)
  for (let start = 0; start < order.length; ) {
    let end = start
    let ids = 0
    while (end < order.length && (end === start || ids + plan[order[end]].expected <= IDS_PER_ROUND)) {
      ids += plan[order[end]].expected
      end++
    }
    const round = order.slice(start, end)
    const take = (reply: CallResult<QueryRow[]>, k: number) => {
      const i = round[k]
      if (results[i]) return
      results[i] = reply.ok
        ? { ok: true, ids: reply.value.map(({ entity }) => entity), lacking: plan[i].lacking }
        : { ok: false }
      onEach?.(results[i], i)
    }
    const replies = await client.callAll<QueryRow[]>('world.query', round.map((i) => queries[i]), take, round.length)
    // In case a reply wasn't reported as it arrived.
    replies.forEach(take)
    start = end
  }
  return results
}

/** How many entities a query matches, read once and kept, as `readInParts` uses. */
export async function countMatching(client: BrpClient, registry: Registry, params: QueryParams) {
  return (await survey(client, registry, params)).total
}

async function planFor(client: BrpClient, registry: Registry, params: QueryParams, own?: string[]) {
  const cache = cacheFor(plans, client)
  const key = JSON.stringify({ match: matchKey(params), own })
  const cached = cache.get(key)
  if (cached) return { key, plan: cached }
  const { total, samples, candidates } = await survey(client, registry, params)
  let parts: Part[]
  if (own) {
    parts = planOwnParts(samples, total, own, candidates)
  } else if (total <= SPLIT_ROWS) {
    parts = [{ with: [], without: [] }]
  } else {
    parts = planParts(samples, Math.min(MAX_PARTS, Math.ceil(total / ROWS_PER_PART)), candidates)
  }
  const shares = parts.map((part) => samples.filter((components) => inPart(components, part)).length)
  const plan = { parts, shares, total, samples: samples.length }
  cache.set(key, plan)
  return { key, plan }
}

/** Forgets what was learned about a query, so its next read counts and plans again. */
function forget(client: BrpClient, key: string, params: QueryParams) {
  cacheFor(plans, client).delete(key)
  cacheFor(surveys, client).delete(matchKey(params))
}

export type ReadOptions = {
  /** Hears each part's new rows as it arrives, so a view can show them before the last. */
  onPart?: (rows: QueryRow[]) => void
  /**
   * Stops after about this many entities. The smallest parts go first, so what's read covers
   * as many different kinds of entity as it can.
   */
  maxRows?: number
  /** Reads only the first this many parts, in the same order, as an earlier read stopped at. */
  maxParts?: number
  /** Reads only entities with at least one of these components. */
  own?: string[]
}

export type ReadResult = {
  rows: QueryRow[]
  /** How many entities match the query, whether read or not, from its first read. */
  total: number
  /** How many parts were read, to read the same ones again with `maxParts`. */
  partsRead: number
  /** Whether every part was read. */
  complete: boolean
}

/**
 * Runs a `world.query` and returns its rows, as one request on a small world. Above
 * `SPLIT_ROWS`, or with `own`, it sends the query in parts, one after another, so the app
 * answers each in its own frame instead of pausing once for all of them. The first time, it
 * reads the matching IDs and a small sample of entities to choose the parts, and reuses them.
 *
 * An entity that gains or loses a part's component between two parts can be read twice,
 * which is dropped here, or missed until the next load.
 */
export async function readInParts(
  client: BrpClient,
  registry: Registry,
  params: QueryParams,
  options: ReadOptions = {},
): Promise<ReadResult> {
  const { onPart, maxRows = Infinity, maxParts = Infinity, own } = options
  const { key, plan } = await planFor(client, registry, params, own)

  if (plan.parts.length === 1 && !own) {
    const rows = await client.call<QueryRow[]>('world.query', params)
    // Grown past the limit, so the next load plans parts.
    if (rows.length > SPLIT_ROWS) forget(client, key, params)
    return { rows, total: plan.total, partsRead: 1, complete: true }
  }

  // The parts the sample says are smallest go first, always in the same order, so a budget
  // covers as many kinds of entity as it can, and `maxParts` picks the same parts again.
  const order = plan.parts.map((_, i) => i).sort((a, b) => plan.shares[a] - plan.shares[b] || a - b)
  const perSample = plan.samples > 0 ? plan.total / plan.samples : 0
  let chosen = 0
  let expected = 0
  for (const index of order) {
    if (chosen >= maxParts || (chosen > 0 && expected + plan.shares[index] * perSample > maxRows)) break
    expected += plan.shares[index] * perSample
    chosen++
  }
  const reading = order.slice(0, chosen)

  const rows: QueryRow[] = []
  const seen = new Set<string>()
  let largest = 0
  const take = (result: { ok: boolean; value?: QueryRow[] }) => {
    if (!result.ok || !result.value) return
    largest = Math.max(largest, result.value.length)
    const fresh: QueryRow[] = []
    for (const row of result.value) {
      const id = String(row.entity)
      if (!seen.has(id)) {
        seen.add(id)
        fresh.push(row)
        rows.push(row)
      }
    }
    onPart?.(fresh)
  }
  // Parts no sampled entity fell in are likely tiny, so they go together, and the rest one at
  // a time. On a small world they all go together, as one query would have.
  const small = plan.total <= SPLIT_ROWS
  const batches = small
    ? [reading]
    : [reading.filter((i) => plan.shares[i] === 0), reading.filter((i) => plan.shares[i] > 0)]
  for (const [b, batch] of batches.entries()) {
    if (batch.length === 0) continue
    const results = await client.callAll<QueryRow[]>(
      'world.query',
      batch.map((index) => withPart(params, plan.parts[index])),
      take,
      small || b === 0 ? batch.length : 1,
    )
    const failed = results.find((result) => !result.ok)
    if (failed && !failed.ok) {
      // A part can only fail where the whole query would, so report it the same way.
      forget(client, key, params)
      throw failed.error
    }
  }

  const complete = reading.length === plan.parts.length
  if (complete && !own) {
    // Plans again next time if the world has shrunk, or one part has grown to twice its share.
    const share = Math.max(ROWS_PER_PART, rows.length / plan.parts.length)
    if (rows.length <= SPLIT_ROWS || largest > 2 * share) forget(client, key, params)
  }
  return { rows, total: plan.total, partsRead: reading.length, complete }
}

/** `readInParts` for every row, with no budget. */
export async function queryInParts(
  client: BrpClient,
  registry: Registry,
  params: QueryParams,
  onPart?: (rows: QueryRow[]) => void,
) {
  return (await readInParts(client, registry, params, { onPart })).rows
}
