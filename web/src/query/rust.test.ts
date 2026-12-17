import { describe, expect, test } from 'bun:test'
import type { Registry } from '@/schema/registry'
import { EMPTY_QUERY } from './model'
import { toRust } from './rust'

const NAME = 'bevy_ecs::name::Name'
const HEALTH = 'game::Health'
const UNIT = 'game::Unit'
const DEAD = 'game::Dead'
const SHIELD = 'game::Shield'
const registry = {
  [NAME]: { shortPath: 'Name', typePath: NAME, kind: 'Struct' },
  [HEALTH]: { shortPath: 'Health', typePath: HEALTH, kind: 'Struct' },
  [UNIT]: { shortPath: 'Unit', typePath: UNIT, kind: 'Struct' },
  [DEAD]: { shortPath: 'Dead', typePath: DEAD, kind: 'Struct' },
  [SHIELD]: { shortPath: 'Shield', typePath: SHIELD, kind: 'Struct' },
} as Registry

describe('toRust', () => {
  test('writes an empty query as every entity', () => {
    expect(toRust(EMPTY_QUERY, registry)).toBe('Query<Entity>')
  })

  test('fetches a required column by reference, without repeating it as a filter', () => {
    expect(toRust({ ...EMPTY_QUERY, columns: [HEALTH], with: [HEALTH, UNIT] }, registry)).toBe(
      'Query<(Entity, &Health), With<Unit>>',
    )
  })

  test('makes a column the query only shows optional', () => {
    expect(toRust({ ...EMPTY_QUERY, columns: [NAME] }, registry)).toBe('Query<(Entity, Option<&Name>)>')
  })

  test('writes has as Has, and without as Without', () => {
    expect(toRust({ ...EMPTY_QUERY, has: [SHIELD], with: [UNIT], without: [DEAD] }, registry)).toBe(
      'Query<(Entity, Has<Shield>), (With<Unit>, Without<Dead>)>',
    )
  })

  test('adds value filters and sorting as comments', () => {
    const query = {
      ...EMPTY_QUERY,
      columns: [HEALTH],
      with: [HEALTH],
      filters: [{ component: HEALTH, path: 'current', operator: '<' as const, value: '50' }],
      sort: { component: NAME, path: '', descending: true },
    }
    expect(toRust(query, registry)).toBe(
      'Query<(Entity, &Health)>\n// then keep Health.current < 50\n// sorted by Name, highest first',
    )
  })

  test('falls back to the full path for a type the registry lacks', () => {
    expect(toRust({ ...EMPTY_QUERY, with: ['other::Thing'] }, registry)).toBe('Query<Entity, With<other::Thing>>')
  })
})
