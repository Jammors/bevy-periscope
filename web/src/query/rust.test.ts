import { describe, expect, test } from 'bun:test'
import type { Registry } from '@/schema/registry'
import { EMPTY_QUERY } from './model'
import { toRust } from './rust'

const NAME = 'bevy_ecs::name::Name'
const HEALTH = 'game::Health'
const UNIT = 'game::Unit'
const DEAD = 'game::Dead'
const registry = {
  [NAME]: { shortPath: 'Name', typePath: NAME, kind: 'Struct', reflectTypes: ['Serialize'] },
  [HEALTH]: { shortPath: 'Health', typePath: HEALTH, kind: 'Struct', properties: { current: { type: { $ref: '#/$defs/f32' } } } },
  [UNIT]: { shortPath: 'Unit', typePath: UNIT, kind: 'Struct' },
  [DEAD]: { shortPath: 'Dead', typePath: DEAD, kind: 'Struct' },
} as Registry

describe('toRust', () => {
  test('writes an empty query as every entity', () => {
    expect(toRust(EMPTY_QUERY, registry)).toBe('Query<Entity>')
  })

  test('fetches a component with a value by reference, and a marker as With', () => {
    expect(toRust({ ...EMPTY_QUERY, with: [HEALTH, UNIT] }, registry)).toBe('Query<(Entity, &Health), With<Unit>>')
  })

  test('writes Name as With, since every row shows it already', () => {
    expect(toRust({ ...EMPTY_QUERY, with: [NAME] }, registry)).toBe('Query<Entity, With<Name>>')
  })

  test('writes without as Without', () => {
    expect(toRust({ ...EMPTY_QUERY, with: [UNIT], without: [DEAD] }, registry)).toBe(
      'Query<Entity, (With<Unit>, Without<Dead>)>',
    )
  })

  test('adds value filters and sorting as comments', () => {
    const query = {
      ...EMPTY_QUERY,
      with: [HEALTH],
      filters: [{ component: HEALTH, path: 'current', operator: '<' as const, value: '50' }],
      sort: { component: NAME, path: '', descending: true },
    }
    expect(toRust(query, registry)).toBe(
      'Query<(Entity, &Health)>\n// then keep Health.current < 50\n// sorted by Name, highest first',
    )
  })

  test('falls back to the full path for a type the registry lacks', () => {
    expect(toRust({ ...EMPTY_QUERY, without: ['other::Thing'] }, registry)).toBe('Query<Entity, Without<other::Thing>>')
  })
})
