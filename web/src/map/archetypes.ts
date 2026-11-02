import type { BrpClient } from '@/brp/client'
import type { EntityId, QueryRow } from '@/brp/world'

/** Enough to find common archetypes, without ever stalling the app. */
export const SAMPLE_SIZE = 300

export type Archetype = {
  key: string
  components: string[]
  /** How many sampled entities had this exact set. */
  sampled: number
  /** Estimated entities in the world. Exact when `ArchetypeMap.exact` is true. */
  count: number
  example: EntityId
}

export type ArchetypeMap = {
  archetypes: Archetype[]
  total: number
  sampled: number
  exact: boolean
}

/** Picks evenly spaced items, so large archetypes are represented in proportion. */
export function sampleEvenly<T>(items: T[], max: number) {
  if (items.length <= max) {
    return items
  }
  return Array.from({ length: max }, (_, i) => items[Math.floor((i * items.length) / max)])
}

export function groupArchetypes(
  samples: { id: EntityId; components: string[] }[],
  total: number,
): ArchetypeMap {
  const groups = new Map<string, Archetype>()
  for (const { id, components } of samples) {
    const sorted = components.toSorted()
    const key = sorted.join('|')
    const group = groups.get(key)
    if (group) {
      group.sampled += 1
    } else {
      groups.set(key, { key, components: sorted, sampled: 1, count: 0, example: id })
    }
  }

  const exact = samples.length === total
  const archetypes = [...groups.values()]
    .map((group) => ({
      ...group,
      count: exact ? group.sampled : Math.round((group.sampled / samples.length) * total),
    }))
    .toSorted((a, b) => b.sampled - a.sampled)
  return { archetypes, total, sampled: samples.length, exact }
}

/**
 * Reads the component sets of a sample of entities. Asking BRP for every
 * component of every entity took 16s and froze the app for 10s at 100k entities,
 * while these small requests are spread across frames.
 */
export async function listArchetypes(client: BrpClient): Promise<ArchetypeMap> {
  const rows = await client.call<QueryRow[]>('world.query', { data: {} })
  const ids = sampleEvenly(rows.map((row) => row.entity), SAMPLE_SIZE)
  const results = await client.callAll<string[]>(
    'world.list_components',
    ids.map((entity) => ({ entity })),
  )
  const samples = results.flatMap((result, i) =>
    result.ok ? [{ id: ids[i], components: result.value }] : [],
  )
  return groupArchetypes(samples, rows.length)
}
