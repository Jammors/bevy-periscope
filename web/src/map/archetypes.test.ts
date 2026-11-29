import { describe, expect, test } from 'bun:test'
import type { BrpClient, CallResult } from '@/brp/client'
import { type ArchetypeMap, groupArchetypes, listArchetypes, sampleEvenly, spreadOrder } from './archetypes'

describe('sampleEvenly', () => {
  test('keeps everything under the limit', () => {
    expect(sampleEvenly([1, 2, 3], 5)).toEqual([1, 2, 3])
  })

  test('spreads picks across the list', () => {
    expect(sampleEvenly([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 5)).toEqual([0, 2, 4, 6, 8])
  })
})

describe('groupArchetypes', () => {
  const samples = [
    { id: 1, components: ['A', 'B'] },
    { id: 2, components: ['B', 'A'] },
    { id: 3, components: ['C'] },
  ]

  test('groups the same set in any order, largest first', () => {
    const { archetypes } = groupArchetypes(samples, 3)

    expect(archetypes.map(({ components }) => components)).toEqual([['A', 'B'], ['C']])
  })

  test('is exact when every entity was read', () => {
    const map = groupArchetypes(samples, 3)

    expect(map.exact).toBe(true)
    expect(map.archetypes[0].count).toBe(2)
  })

  test('scales counts up from a sample', () => {
    const map = groupArchetypes(samples, 300)

    expect(map.exact).toBe(false)
    expect(map.archetypes.map(({ count }) => count)).toEqual([200, 100])
  })
})

describe('spreadOrder', () => {
  test('visits every index once, spreading each prefix out', () => {
    expect(spreadOrder(8)).toEqual([0, 4, 2, 6, 1, 5, 3, 7])
    expect(spreadOrder(5).toSorted()).toEqual([0, 1, 2, 3, 4])
    expect(spreadOrder(1)).toEqual([0])
  })
})

describe('listArchetypes', () => {
  /** A world of `size` entities, where the lower half of the IDs have A and the upper half B. */
  function world(size: number): BrpClient {
    return {
      call: async <T,>() => Array.from({ length: size }, (_, entity) => ({ entity, components: {} })) as T,
      callAll: async <T,>(_method: string, paramsList: unknown[], onResult?: (result: CallResult<T>, index: number) => void) =>
        paramsList.map((params, index) => {
          const { entity } = params as { entity: number }
          const result = { ok: true, value: [entity < size / 2 ? 'A' : 'B'] } as CallResult<T>
          onResult?.(result, index)
          return result
        }),
      watch: async () => {},
    }
  }

  test('reports partial maps while samples arrive, then the whole one', async () => {
    const reports: ArchetypeMap[] = []

    const map = await listArchetypes(world(1000), (partial) => reports.push(partial))

    expect(reports.length).toBeGreaterThan(5)
    expect(reports.every(({ complete }) => !complete)).toBe(true)
    expect(reports[0]).toMatchObject({ sampled: 20, planned: 300, total: 1000 })
    expect(map).toMatchObject({ complete: true, sampled: 300, planned: 300 })
  })

  test('estimates fairly from the first samples to arrive', async () => {
    const reports: ArchetypeMap[] = []

    await listArchetypes(world(1000), (partial) => reports.push(partial))

    // In ID order, the first 20 would all be from the lower half, and B wouldn't show at all.
    const counts = reports[0].archetypes.map(({ count }) => count)
    expect(counts).toHaveLength(2)
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(400)
  })
})
