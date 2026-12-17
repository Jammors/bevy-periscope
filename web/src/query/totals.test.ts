import { describe, expect, test } from 'bun:test'
import type { QueryRow } from '@/brp/world'
import { registry as base } from '@/schema/testSchema'
import { EMPTY_QUERY } from './model'
import { TOP_VALUES, totalFields, totals } from './totals'

const registry = {
  ...base,
  Unit: {
    typePath: 'Unit',
    shortPath: 'Unit',
    kind: 'Struct',
    reflectTypes: ['Serialize'],
    properties: {
      health: { type: { $ref: '#/$defs/Health' } },
      faction: { type: { $ref: '#/$defs/Faction' } },
      armor: { type: { $ref: '#/$defs/core::option::Option<u32>' } },
      inventory: { type: { $ref: '#/$defs/Items' } },
    },
  },
}

const row = (entity: number, components: Record<string, unknown>): QueryRow => ({ entity, components, has: {} })

describe('totalFields', () => {
  test('finds numbers and countable values through nested structs, skipping lists', () => {
    expect(totalFields(registry, 'Unit')).toEqual([
      { path: 'health.current', kind: 'number' },
      { path: 'health.max', kind: 'number' },
      { path: 'faction', kind: 'value' },
      { path: 'armor', kind: 'number' },
    ])
  })

  test('treats a single-field tuple struct as its field, as BRP sends it', () => {
    expect(totalFields(registry, 'Wrapper')).toEqual([{ path: '', kind: 'number' }])
    expect(totalFields(registry, 'Name')).toEqual([{ path: '', kind: 'value' }])
  })

  test('numbers the fields of a wider tuple struct', () => {
    expect(totalFields(registry, 'Pair')).toEqual([
      { path: '0', kind: 'number' },
      { path: '1', kind: 'value' },
    ])
  })

  test('has nothing to total in a list, or in a type the registry lacks', () => {
    expect(totalFields(registry, 'Items')).toEqual([])
    expect(totalFields(registry, 'Missing')).toEqual([])
  })
})

describe('totals', () => {
  const rows = [
    row(1, { Unit: { health: { current: 10, max: 100 }, faction: 'Neutral', armor: 3 } }),
    row(2, { Unit: { health: { current: 30, max: 100 }, faction: { Player: { team: 1 } }, armor: null } }),
    row(3, { Unit: { health: { current: 20, max: 100 }, faction: { Player: { team: 2 } } } }),
    row(4, {}),
  ]
  const query = { ...EMPTY_QUERY, columns: ['Unit'] }

  test('gives the range and average of numbers, counting rows without a value as missing', () => {
    const [current, , , armor] = totals(rows, query, registry)
    expect(current).toEqual({ kind: 'number', label: 'Unit.health.current', count: 3, missing: 1, min: 10, max: 30, mean: 20 })
    expect(armor).toMatchObject({ label: 'Unit.armor', count: 1, missing: 3, min: 3, max: 3 })
  })

  test('counts enum values by variant, most common first', () => {
    const faction = totals(rows, query, registry)[2]
    expect(faction).toEqual({
      kind: 'value',
      label: 'Unit.faction',
      count: 3,
      missing: 1,
      distinct: 2,
      top: [
        { value: 'Player', count: 2 },
        { value: 'Neutral', count: 1 },
      ],
    })
  })

  test('keeps only the most common values', () => {
    const many = Array.from({ length: TOP_VALUES + 5 }, (_, i) => row(i, { Name: `Unit ${i}` }))
    const [name] = totals(many, { ...EMPTY_QUERY, columns: ['Name'] }, registry)
    expect(name).toMatchObject({ kind: 'value', count: TOP_VALUES + 5, distinct: TOP_VALUES + 5 })
    expect(name.kind === 'value' && name.top).toHaveLength(TOP_VALUES)
  })

  test('leaves out fields no row has, and columns that can’t be read', () => {
    expect(totals([row(1, {})], query, registry)).toEqual([])
    expect(totals(rows, { ...EMPTY_QUERY, columns: ['Missing'] }, registry)).toEqual([])
  })
})
