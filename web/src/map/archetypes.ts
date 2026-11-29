import type { BrpClient } from '@/brp/client'
import type { QueryRow } from '@/brp/world'

/** Enough to find common archetypes, without ever stalling the app. */
export const SAMPLE_SIZE = 300
/** How many more samples arrive before the view redraws with them. */
const PROGRESS_STEP = 20

export type Archetype = {
  key: string
  components: string[]
  /** How many sampled entities had this exact set. */
  sampled: number
  /** Estimated entities in the world. Exact when `ArchetypeMap.exact` is true. */
  count: number
}

export type ArchetypeMap = {
  archetypes: Archetype[]
  total: number
  sampled: number
  exact: boolean
  /** False while samples are still arriving. */
  complete: boolean
  /** How many entities will be sampled in all. */
  planned: number
}

/** Picks evenly spaced items, so large archetypes are represented in proportion. */
export function sampleEvenly<T>(items: T[], max: number) {
  if (items.length <= max) {
    return items
  }
  return Array.from({ length: max }, (_, i) => items[Math.floor((i * items.length) / max)])
}

/**
 * Orders `count` indices so that every prefix is spread across them, like 0, 4, 2, 6, 1, 5…
 * Requests go out in this order, so the first results to arrive are already a fair sample.
 */
export function spreadOrder(count: number) {
  const bits = Math.max(1, Math.ceil(Math.log2(count)))
  const reversed = (index: number) => {
    let result = 0
    for (let bit = 0; bit < bits; bit++) {
      result = (result << 1) | ((index >> bit) & 1)
    }
    return result
  }
  return Array.from({ length: count }, (_, i) => i).toSorted((a, b) => reversed(a) - reversed(b))
}

export function groupArchetypes(
  samples: { components: string[] }[],
  total: number,
  planned = samples.length,
): ArchetypeMap {
  const groups = new Map<string, Archetype>()
  for (const { components } of samples) {
    const sorted = components.toSorted()
    const key = sorted.join('|')
    const group = groups.get(key)
    if (group) {
      group.sampled += 1
    } else {
      groups.set(key, { key, components: sorted, sampled: 1, count: 0 })
    }
  }

  const exact = samples.length === total
  const archetypes = [...groups.values()]
    .map((group) => ({
      ...group,
      count: exact ? group.sampled : Math.round((group.sampled / samples.length) * total),
    }))
    .toSorted((a, b) => b.sampled - a.sampled)
  return { archetypes, total, sampled: samples.length, exact, complete: true, planned }
}

/**
 * Reads the component sets of a sample of entities. Asking BRP for every
 * component of every entity took 16s and froze the app for 10s at 100k entities,
 * while these small requests are spread across frames.
 */
export async function listArchetypes(
  client: BrpClient,
  onProgress?: (partial: ArchetypeMap) => void,
): Promise<ArchetypeMap> {
  const rows = await client.call<QueryRow[]>('world.query', { data: {} })
  const sampled = sampleEvenly(rows.map((row) => row.entity), SAMPLE_SIZE)
  const ids = spreadOrder(sampled.length).map((index) => sampled[index])
  const samples: { components: string[] }[] = []
  let reported = 0
  await client.callAll<string[]>(
    'world.list_components',
    ids.map((entity) => ({ entity })),
    (result) => {
      if (result.ok) samples.push({ components: result.value })
      if (onProgress && samples.length - reported >= PROGRESS_STEP && samples.length < ids.length) {
        reported = samples.length
        onProgress({ ...groupArchetypes(samples, rows.length, ids.length), complete: false })
      }
    },
  )
  return groupArchetypes(samples, rows.length, ids.length)
}
