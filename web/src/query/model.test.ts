import { describe, expect, test } from 'bun:test'
import type { QueryRow } from '@/brp/world'
import { registry } from '@/schema/testSchema'
import { columnsOf, decodeQuery, EMPTY_QUERY, encodeQuery, matchesFilter, needsAllValues, type Operator, readField, sortRows } from './model'

const HEALTH = 'game::Health'
const FACTION = 'game::Faction'
const POSITION = 'game::Position'

function row(entity: number, components: Record<string, unknown>): QueryRow {
  return { entity, components }
}

const unit = row(1, {
  [HEALTH]: { current: 10, max: 100 },
  [FACTION]: { Enemy: 'Goblins' },
  [POSITION]: [1, 2, 3],
  'game::Label': 'Boss',
  'game::Serial': 9007199254740993n,
})

function matches(component: string, path: string, operator: Operator, value: string) {
  return matchesFilter(unit, { component, path, operator, value })
}

describe('readField', () => {
  test('reads nested fields, array indexes and whole values', () => {
    expect(readField(unit, { component: HEALTH, path: 'current' })).toBe(10)
    expect(readField(unit, { component: POSITION, path: '1' })).toBe(2)
    expect(readField(unit, { component: 'game::Label', path: '' })).toBe('Boss')
  })

  test('is undefined for a missing path or component', () => {
    expect(readField(unit, { component: HEALTH, path: 'current.deep' })).toBeUndefined()
    expect(readField(unit, { component: 'game::Other', path: '' })).toBeUndefined()
  })
})

describe('suggested fields on serde-renamed values', () => {
  // Loadout has #[serde(rename_all = "camelCase")], so BRP reports serde's names.
  const loadout = row(4, { 'game::Loadout': { primaryWeapon: 'Crossbow', armorRating: 2.5 } })

  test('reads a Rust field name from its camelCase value', () => {
    expect(readField(loadout, { component: 'game::Loadout', path: 'primary_weapon' })).toBe('Crossbow')
    expect(matchesFilter(loadout, { component: 'game::Loadout', path: 'primary_weapon', operator: '=', value: 'Crossbow' })).toBe(true)
  })

  test('sorts by a Rust field name', () => {
    const lighter = row(5, { 'game::Loadout': { primaryWeapon: 'Bow', armorRating: 1 } })
    const sorted = sortRows([loadout, lighter], { component: 'game::Loadout', path: 'armor_rating', descending: false })
    expect(sorted.map(({ entity }) => entity)).toEqual([5, 4])
  })
})

describe('matchesFilter', () => {
  test('compares numbers numerically', () => {
    expect(matches(HEALTH, 'current', '<', '9')).toBe(false)
    expect(matches(HEALTH, 'current', '<', '100')).toBe(true)
    expect(matches(HEALTH, 'current', '>=', '10')).toBe(true)
    expect(matches(HEALTH, 'current', '=', '10.0')).toBe(true)
    expect(matches(HEALTH, 'current', '!=', '10')).toBe(false)
  })

  test('compares text and matches case-insensitively with contains', () => {
    expect(matches('game::Label', '', '=', 'Boss')).toBe(true)
    expect(matches('game::Label', '', 'contains', 'bos')).toBe(true)
  })

  test('searches inside whole structured values', () => {
    expect(matches(FACTION, '', 'contains', 'goblins')).toBe(true)
  })

  test('handles bigint values', () => {
    expect(matches('game::Serial', '', '>', '5')).toBe(true)
  })

  test('tells neighbouring u64 values apart', () => {
    const seeded = row(3, { 'game::Seed': 18446744073709551614n })
    const filter = { component: 'game::Seed', path: '', value: '18446744073709551615' }
    expect(matchesFilter(seeded, { ...filter, operator: '=' })).toBe(false)
    expect(matchesFilter(seeded, { ...filter, operator: '<' })).toBe(true)
  })

  test('never matches a row without the field', () => {
    expect(matches('game::Other', '', '!=', 'x')).toBe(false)
  })
})

describe('sortRows', () => {
  const rows = [
    row(1, { [HEALTH]: { current: 5 } }),
    row(2, {}),
    row(3, { [HEALTH]: { current: 50 } }),
  ]
  const field = { component: HEALTH, path: 'current' }

  test('sorts ascending and descending', () => {
    const ids = (descending: boolean) =>
      sortRows(rows, { ...field, descending }).map((sorted) => sorted.entity)

    expect(ids(false)).toEqual([1, 3, 2])
    expect(ids(true)).toEqual([3, 1, 2])
  })
})

describe('columnsOf', () => {
  test('shows each component the query needs that has a value, in order', () => {
    const marker = { typePath: 'Boss', shortPath: 'Boss', kind: 'Struct' }
    const opaque = { typePath: 'Handle', shortPath: 'Handle', kind: 'Value' }
    const withMore = { ...registry, Boss: marker, Handle: opaque }
    const query = { ...EMPTY_QUERY, with: ['Stance', 'Boss', 'Handle', 'Name', 'bevy_ecs::name::Name'] }
    // The test schema's Name stands for any readable tuple struct. Bevy's Name is on every row already.
    expect(columnsOf(query, withMore)).toEqual(['Stance', 'Name'])
  })

  test('has no columns for what the query must not have', () => {
    expect(columnsOf({ ...EMPTY_QUERY, without: ['Stance'] }, registry)).toEqual([])
  })
})

describe('needsAllValues', () => {
  test('is false unless filtering or sorting on values', () => {
    expect(needsAllValues({ ...EMPTY_QUERY, with: [HEALTH] })).toBe(false)
  })

  test('is true with a filter or sort', () => {
    const filter = { component: HEALTH, path: '', operator: '=' as const, value: '1' }

    expect(needsAllValues({ ...EMPTY_QUERY, filters: [filter] })).toBe(true)
    expect(
      needsAllValues({ ...EMPTY_QUERY, sort: { component: HEALTH, path: '', descending: true } }),
    ).toBe(true)
  })
})

describe('encoded queries', () => {
  const query = {
    ...EMPTY_QUERY,
    with: [HEALTH, FACTION],
    filters: [{ component: HEALTH, path: 'current', operator: '<' as Operator, value: '20' }],
    sort: { component: HEALTH, path: 'current', descending: true },
  }

  test('come back the same, without the empty lists', () => {
    const text = encodeQuery(query)
    expect(text).not.toContain('without')
    expect(decodeQuery(text)).toEqual(query)
    expect(decodeQuery(encodeQuery(EMPTY_QUERY))).toEqual(EMPTY_QUERY)
  })

  test("aren't read from anything else", () => {
    expect(decodeQuery('not json')).toBeUndefined()
    expect(decodeQuery('[]')).toBeUndefined()
    expect(decodeQuery('{"with":[1]}')).toBeUndefined()
    expect(decodeQuery('{"filters":[{"component":"a","path":"","operator":"~","value":""}]}')).toBeUndefined()
    expect(decodeQuery('{"sort":{"component":"a","path":""}}')).toBeUndefined()
  })
})
