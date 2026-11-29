import { describe, expect, test } from 'bun:test'
import type { BrpClient, CallResult } from '@/brp/client'
import type { QueryRow } from '@/brp/world'
import { countsInFlight, loadOverview, type Overview } from './overview'

const component = (typePath: string) => ({
  typePath,
  shortPath: typePath.split('::')[1],
  crateName: 'game',
  kind: 'Struct',
  reflectTypes: ['Component'],
})
const registry = { 'game::Health': component('game::Health'), 'game::Armor': component('game::Armor') }
const holders: Record<string, number> = { 'game::Health': 3, 'game::Armor': 5 }
const rows = (count: number) => Array.from({ length: count }, (_, entity): QueryRow => ({ entity, components: {} }))

/** An app with 4 entities and no resources, where components answer in the order given. */
function client(order: string[]): BrpClient {
  return {
    // Asked for resource entities, or entities without any of the app's components, it has
    // none: all 4 are the app's.
    call: async <T,>(method: string, params?: unknown) =>
      (method === 'world.list_resources' || (params as { filter?: unknown })?.filter ? [] : rows(4)) as T,
    callAll: async <T,>(_method: string, paramsList: unknown[], onResult?: (result: CallResult<T>, index: number) => void) => {
      const types = paramsList.map((params) => (params as { filter: { with: string[] } }).filter.with[0])
      const results = types.map((type) => ({ ok: true, value: rows(holders[type]) }) as CallResult<T>)
      for (const type of order) onResult?.(results[types.indexOf(type)], types.indexOf(type))
      return results
    },
    watch: async () => {},
  }
}

describe('loadOverview', () => {
  test('reports each part as it arrives, keeping components in name order', async () => {
    const reports: Overview[] = []

    await loadOverview(client(['game::Health', 'game::Armor']), registry, [], (partial) => reports.push(partial))

    expect(reports.every(({ complete }) => !complete)).toBe(true)
    const firstCount = reports.find(({ components }) => components.some(({ count }) => count !== undefined))
    expect(firstCount?.components.map(({ name, count }) => [name, count])).toEqual([
      ['Armor', undefined],
      ['Health', 3],
    ])
    expect(reports.at(-1)?.yours).toBe(4)
  })

  test('sorts by count once everything has arrived', async () => {
    const overview = await loadOverview(client(['game::Armor', 'game::Health']), registry, [])

    expect(overview.complete).toBe(true)
    expect(overview.components.map(({ name, count }) => [name, count])).toEqual([
      ['Armor', 5],
      ['Health', 3],
    ])
    expect(overview).toMatchObject({ yours: 4, resourceCount: 0, savedCounts: {} })
  })
})

describe('countsInFlight', () => {
  test('sends a small world all at once, and a large one a few at a time', () => {
    expect(countsInFlight(1000)).toBe(150)
    expect(countsInFlight(50_000)).toBe(3)
    expect(countsInFlight(1_000_000)).toBe(3)
    expect(countsInFlight(0)).toBeGreaterThan(3)
  })
})
