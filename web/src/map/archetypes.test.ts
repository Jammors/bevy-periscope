import { describe, expect, test } from 'bun:test'
import { groupArchetypes, sampleEvenly } from './archetypes'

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
    expect(archetypes[0].example).toBe(1)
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
