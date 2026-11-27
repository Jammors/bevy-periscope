import { describe, expect, test } from 'bun:test'
import { entityTree, previewLines, previewParts, previewText, roundTree } from './preview'
import type { Registry } from './registry'
import { ref, registry as base, struct } from './testSchema'
import { buildTree } from './tree'

const ENTITY = 'bevy_ecs::entity::Entity'

const registry: Registry = {
  ...base,
  [ENTITY]: { typePath: ENTITY, shortPath: 'Entity', kind: 'Value', type: 'object' },
  Strings: { typePath: 'Strings', shortPath: 'Strings', kind: 'List', items: ref('String') },
  Stats: { typePath: 'Stats', shortPath: 'Stats', kind: 'Map', keyType: ref('String'), valueType: ref('i32') },
  Waves: { typePath: 'Waves', shortPath: 'Waves', kind: 'Map', keyType: ref('u32'), valueType: ref('Strings') },
  Triple: { typePath: 'Triple', shortPath: 'Triple', kind: 'Tuple', prefixItems: [ref('u32'), ref('String'), ref('bool')] },
  Bag: struct('Bag', {
    items: ref('Strings'),
    stats: ref('Stats'),
    health: ref('Health'),
    nested: ref('Nested'),
    owner: ref(ENTITY),
  }),
  Wide: struct(
    'Wide',
    Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, ref('u32')])),
  ),
}

const preview = (typePath: string, value: unknown) =>
  previewText(previewParts(buildTree(registry, typePath, value)))

describe('previewParts', () => {
  test('lists a struct’s fields as key value pairs', () => {
    expect(preview('Health', { current: 99.5, max: 100 })).toBe('current 99.5 · max 100')
  })

  test('colours keys and values like the tree', () => {
    expect(previewParts(buildTree(registry, 'Health', { current: 1, max: 2 }))).toEqual([
      { text: 'current ', tone: 'key' },
      { text: '1', tone: 'number' },
      { text: ' · ', tone: 'muted' },
      { text: 'max ', tone: 'key' },
      { text: '2', tone: 'number' },
    ])
  })

  test('names a vector’s axes, and keeps a small struct inside another in place', () => {
    expect(preview('Position', [1, 2, 3])).toBe('x 1 · y 2 · z 3')
    expect(preview('Bag', {
      items: ['a', 'b'],
      stats: { luck: 1 },
      health: { current: 1, max: 2 },
      nested: { health: { current: 1, max: 2 }, active: true },
      owner: 4294967259,
    })).toBe('items [2 items] · stats {1 entry} · health {current 1, max 2} · nested {2 fields} · owner 36v0')
  })

  test('shows lists by position, and maps by key even when the keys are numbers', () => {
    expect(preview('Strings', ['a', 'b'])).toBe('["a", "b"]')
    expect(preview('Waves', { '5': ['x'], '10': [] })).toBe('5 [1 item] · 10 [0 items]')
    expect(preview('Triple', [7, 'seven', true])).toBe('7 · "seven" · true')
  })

  test('shows an enum’s variant, then what it holds', () => {
    expect(preview('Faction', 'Neutral')).toBe('Neutral')
    expect(preview('Faction', { Player: { team: 2 } })).toBe('Player team 2')
    expect(preview('Faction', { Enemy: 'Orcs' })).toBe('Enemy "Orcs"')
  })

  test('counts the rest past the limit', () => {
    const wide = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, i]))
    expect(preview('Wide', wide)).toMatch(/f7 7 · \+2 more$/)
  })

  test('falls back to JSON on one line without a schema', () => {
    expect(preview('Unknown', { a: [1, 2] })).toBe('{"a":[1,2]}')
    expect(preview('Name', 'Unit 1')).toBe('"Unit 1"')
  })

  test('lists a whole entity’s components by name', () => {
    const entity = entityTree(registry, [
      { typePath: 'Health', name: 'Health', value: { current: 1, max: 2 } },
      { typePath: 'Wrapper', name: 'Wrapper', value: 5 },
    ])
    expect(previewText(previewParts(entity))).toBe('Health {current 1, max 2} · Wrapper 5')
  })

  test('shows empty collections', () => {
    expect(preview('Strings', [])).toBe('[]')
    expect(preview('Stats', {})).toBe('{}')
  })
})

describe('previewLines', () => {
  const lines = (typePath: string, value: unknown) =>
    previewLines(roundTree(buildTree(registry, typePath, value), 3)).map(previewText)

  test('puts each field on a line, with small nested values in place and decimals rounded', () => {
    const transform = { health: { current: 12.500000953674316, max: 100 }, active: true }
    expect(lines('Nested', transform)).toEqual(['health {current 12.5, max 100}', 'active true'])
    expect(lines('Position', [40, 6.123456, 0])).toEqual(['x 40', 'y 6.123', 'z 0'])
  })

  test('keeps a value without named fields to one line', () => {
    expect(lines('Strings', ['a', 'b'])).toEqual(['["a", "b"]'])
    expect(lines('Faction', { Player: { team: 2 } })).toEqual(['Player team 2'])
    expect(lines('Name', 'Mess Hall')).toEqual(['"Mess Hall"'])
  })

  test('shows a few fields, and says how many more', () => {
    const wide = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, i]))
    expect(lines('Wide', wide)).toEqual(['f0 0', 'f1 1', 'f2 2', 'f3 3', 'f4 4', '+5 more'])
  })

  test('rounds numbers inside JSON too', () => {
    expect(lines('Unknown', { a: 0.123456 })).toEqual(['{"a":0.123}'])
  })
})
