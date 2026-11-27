import { describe, expect, test } from 'bun:test'
import type { Registry } from './registry'
import { ref, registry as base, struct } from './testSchema'
import { buildTree, draftOf, formatJson, newKey, parseDraft, parseEntity, parseKey, type TreeNode, walk } from './tree'

const ENTITY = 'bevy_ecs::entity::Entity'

const registry: Registry = {
  ...base,
  [ENTITY]: { typePath: ENTITY, shortPath: 'Entity', kind: 'Value', type: 'object' },
  Strings: { typePath: 'Strings', shortPath: 'Strings', kind: 'List', items: ref('String') },
  Stats: { typePath: 'Stats', shortPath: 'Stats', kind: 'Map', keyType: ref('String'), valueType: ref('i32') },
  Tags: { typePath: 'Tags', shortPath: 'Tags', kind: 'Set', items: ref('String') },
  Quad: { typePath: 'Quad', shortPath: 'Quad', kind: 'Array', items: ref('f32') },
  Triple: { typePath: 'Triple', shortPath: 'Triple', kind: 'Tuple', prefixItems: [ref('u32'), ref('String'), ref('bool')] },
  Terrain: {
    typePath: 'Terrain',
    shortPath: 'Terrain',
    kind: 'Enum',
    oneOf: [{ shortPath: 'Plains' }, { shortPath: 'Hills' }],
  },
  Costs: { typePath: 'Costs', shortPath: 'Costs', kind: 'Map', keyType: ref('Terrain'), valueType: ref('f32') },
  Owners: { typePath: 'Owners', shortPath: 'Owners', kind: 'Map', keyType: ref(ENTITY), valueType: ref('String') },
  Waves: { typePath: 'Waves', shortPath: 'Waves', kind: 'Map', keyType: ref('u32'), valueType: ref('Strings') },
  Bag: struct('Bag', {
    items: ref('Strings'),
    stats: ref('Stats'),
    tags: ref('Tags'),
    quad: ref('Quad'),
    triple: ref('Triple'),
    maybe: ref('core::option::Option<u32>'),
    owner: ref(ENTITY),
  }),
  Leaders: struct('Leaders', { by_name: ref('Squads') }),
  Squads: { typePath: 'Squads', shortPath: 'Squads', kind: 'Map', keyType: ref('String'), valueType: ref('Health') },
}

/** The node at `label`, which must exist. */
function at(root: TreeNode, label: string) {
  const found = walk(root).find((node) => node.label === label)
  if (!found) {
    throw new Error(`No node labelled ${label}`)
  }
  return found
}

describe('buildTree', () => {
  test('finds each field of a struct, each writing its own path', () => {
    const tree = buildTree(registry, 'Health', { current: 1, max: 2 })

    expect(tree).toMatchObject({ kind: 'fields', label: '' })
    expect(at(tree, 'max')).toMatchObject({
      kind: 'number',
      key: 'max',
      keys: ['max'],
      write: { path: '.max', keys: ['max'] },
      integer: false,
    })
  })

  test('nests structs and labels them with dots', () => {
    const tree = buildTree(registry, 'Nested', { health: { current: 1, max: 2 }, active: true })

    expect(at(tree, 'health.current')).toMatchObject({ key: 'current', write: { path: '.health.current' } })
    expect(at(tree, 'active').kind).toBe('boolean')
  })

  test('maps a serde case change to the Rust name', () => {
    expect(at(buildTree(registry, 'Renamed', { primaryWeapon: 'Bow' }), 'primaryWeapon')).toMatchObject({
      kind: 'string',
      write: { path: '.primary_weapon' },
    })
  })

  test('uses JSON for a struct with a name it cannot match, warning when fields are hidden', () => {
    expect(buildTree(registry, 'Unmatched', { ammo: 1, armor: 2 })).toMatchObject({
      kind: 'json',
      write: { path: '' },
      resetsHidden: false,
    })
    expect(buildTree(registry, 'Skipped', { ammo: 1, armor: 2 })).toMatchObject({ kind: 'json', resetsHidden: true })
  })

  test('unwraps single-field tuples, with a path through the field', () => {
    expect(buildTree(registry, 'Wrapper', 5)).toMatchObject({ kind: 'number', write: { path: '.0' }, label: '' })
  })

  test('names a vector by its axes, written by name but kept at its index', () => {
    const tree = buildTree(registry, 'Position', [1, 2, 3])

    expect(tree.kind).toBe('fields')
    expect(at(tree, 'y')).toMatchObject({ value: 2, keys: [1], write: { path: '.0.y' } })
  })

  test('addresses tuples by index and arrays by subscript', () => {
    const tree = buildTree(registry, 'Bag', {
      items: [],
      stats: {},
      tags: [],
      quad: [1, 2, 3, 4],
      triple: [1, 'a', true],
      maybe: null,
      owner: 5,
    })

    expect(at(tree, 'triple.1')).toMatchObject({ kind: 'string', write: { path: '.triple.1' } })
    expect(at(tree, 'quad.2')).toMatchObject({ kind: 'number', write: { path: '.quad[2]' } })
  })

  test('keeps a serde tuple whole, since it has its own format', () => {
    expect(buildTree(registry, 'Name', 'Unit 1')).toMatchObject({ kind: 'json', write: { path: '' } })
  })

  test('uses JSON for a list with no element type, and for unknown types', () => {
    expect(at(buildTree(registry, 'Inventory', { items: ['a'] }), 'items')).toMatchObject({
      kind: 'json',
      write: { path: '.items' },
    })
    expect(buildTree(registry, 'Unknown', 1)).toMatchObject({ kind: 'json', write: { path: '' } })
  })

  test('shows entities as Bevy prints them', () => {
    const tree = buildTree(registry, ENTITY, 4294967259)

    expect(tree.kind).toBe('entity')
    expect(draftOf(tree)).toBe('36v0')
  })
})

describe('collections', () => {
  const bag = {
    items: ['a', 'b'],
    stats: { luck: 1 },
    tags: ['x'],
    quad: [1, 2, 3, 4],
    triple: [1, 'a', true],
    maybe: 7,
    owner: 5,
  }
  const tree = buildTree(registry, 'Bag', bag)

  test('reaches list items by index', () => {
    expect(at(tree, 'items')).toMatchObject({ kind: 'list', template: '' })
    expect(at(tree, 'items.1')).toMatchObject({ kind: 'string', keys: ['items', 1], write: { path: '.items[1]' } })
  })

  test('writes a map entry through the whole map, since paths stop at maps', () => {
    expect(at(tree, 'stats')).toMatchObject({ kind: 'map', keyKind: 'string', template: 0 })
    expect(at(tree, 'stats.luck')).toMatchObject({
      kind: 'number',
      keys: ['stats', 'luck'],
      write: { path: '.stats', keys: ['stats'] },
    })
  })

  test('writes anything deeper in a map through the map too', () => {
    const leaders = buildTree(registry, 'Leaders', { by_name: { Ann: { current: 1, max: 2 } } })

    expect(at(leaders, 'by_name.Ann.max')).toMatchObject({
      keys: ['by_name', 'Ann', 'max'],
      write: { path: '.by_name', keys: ['by_name'] },
    })
  })

  test('writes set items through the set, without keys of their own', () => {
    const [item] = (at(tree, 'tags') as TreeNode & { children: TreeNode[] }).children

    expect(item).toMatchObject({ kind: 'string', key: '', write: { path: '.tags' } })
  })

  test('edits a value in an Option through Some, and can clear it at the Option', () => {
    expect(at(tree, 'maybe')).toMatchObject({
      kind: 'number',
      write: { path: '.maybe.0' },
      clear: { path: '.maybe', keys: ['maybe'] },
    })
  })

  test('types an empty Option as JSON', () => {
    expect(buildTree(registry, 'core::option::Option<u32>', null)).toMatchObject({ kind: 'json', value: null })
  })
})

describe('enums', () => {
  test('offers every variant with a template for its data', () => {
    expect(buildTree(registry, 'Faction', 'Neutral')).toMatchObject({
      kind: 'enum',
      current: 'Neutral',
      children: [],
      variants: [{ name: 'Neutral' }, { name: 'Player', template: { team: 0 } }, { name: 'Enemy', template: '' }],
    })
  })

  test('reaches a struct variant’s fields through the variant', () => {
    const tree = buildTree(registry, 'Faction', { Player: { team: 2 } })

    expect(tree).toMatchObject({ kind: 'enum', current: 'Player' })
    expect(at(tree, 'team')).toMatchObject({ keys: ['Player', 'team'], write: { path: '.team' } })
  })

  test('reaches a single-field tuple variant’s value by index', () => {
    const tree = buildTree(registry, 'Faction', { Enemy: 'Orcs' })

    expect(at(tree, '0')).toMatchObject({ kind: 'string', keys: ['Enemy'], write: { path: '.0' } })
  })

  test('keeps the spelling the app uses when only the case differs', () => {
    const tree = buildTree(registry, 'Stance', 'on_guard')

    expect(tree.kind === 'enum' && tree.variants[0].name).toBe('on_guard')
  })

  test('adds a renamed serde variant it cannot match, with its data as JSON through the enum', () => {
    const tree = buildTree(registry, 'Stance', { charging: { targetId: 1 } })

    expect(tree.kind === 'enum' && tree.variants.map(({ name }) => name)).toEqual(['charging', 'OnGuard', 'Attacking'])
    expect(tree.kind === 'enum' && tree.children).toMatchObject([
      { kind: 'json', keys: ['charging'], write: { path: '', keys: [] } },
    ])
  })

  test('uses JSON for an enum value it cannot read', () => {
    expect(buildTree(registry, 'Faction', 5).kind).toBe('json')
    expect(buildTree(registry, 'Faction', 'Unknown').kind).toBe('json')
  })
})

describe('map keys', () => {
  function map(typePath: string, value: unknown) {
    const tree = buildTree(registry, typePath, value)
    if (tree.kind !== 'map') {
      throw new Error(`${typePath} is not a map`)
    }
    return tree
  }

  test('picks a free key of the right kind for a new entry', () => {
    expect(newKey(map('Stats', { key1: 1 }))).toBe('key2')
    expect(newKey(map('Waves', { '5': [], '10': [] }))).toBe('11')
    expect(newKey(map('Costs', { Plains: 1 }))).toBe('Hills')
    expect(newKey(map('Costs', { Plains: 1, Hills: 2 }))).toBeUndefined()
  })

  test('reads typed keys back, refusing ones the type cannot hold', () => {
    expect(parseKey(map('Waves', {}), ' 15 ')).toEqual({ ok: true, value: '15' })
    expect(parseKey(map('Waves', {}), 'abc').ok).toBe(false)
    expect(parseKey(map('Costs', {}), 'Swamp')).toMatchObject({ ok: false, error: 'Use one of Plains, Hills.' })
    expect(parseKey(map('Owners', {}), '36v0')).toEqual({ ok: true, value: '4294967259' })
  })
})

describe('parseDraft', () => {
  const number = (integer: boolean, unsigned: boolean) =>
    ({ ...buildTree(registry, 'f32', 1), kind: 'number', integer, unsigned }) as TreeNode

  test('parses numbers and rejects other text', () => {
    expect(parseDraft(number(false, false), ' 2.5 ')).toEqual({ ok: true, value: 2.5 })
    expect(parseDraft(number(false, false), 'abc')).toMatchObject({ ok: false })
    expect(parseDraft(number(false, false), '"1"')).toMatchObject({ ok: false })
  })

  test('requires whole numbers for integers, and no sign for unsigned ones', () => {
    expect(parseDraft(number(true, false), '2.5')).toMatchObject({ ok: false })
    expect(parseDraft(number(true, false), '-2')).toEqual({ ok: true, value: -2 })
    expect(parseDraft(number(true, true), '-2')).toMatchObject({ ok: false })
  })

  test('keeps very large integers exact', () => {
    expect(parseDraft(number(true, true), '18446744073709551615')).toEqual({
      ok: true,
      value: 18446744073709551615n,
    })
  })

  test('keeps strings as typed', () => {
    expect(parseDraft(buildTree(registry, 'String', ''), ' 1 ')).toEqual({ ok: true, value: ' 1 ' })
  })

  test('parses JSON and reports invalid text', () => {
    const node = buildTree(registry, 'Unknown', null)

    expect(parseDraft(node, '{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
    expect(parseDraft(node, '{oops')).toMatchObject({ ok: false })
  })

  test('reads an entity as Bevy prints it or as its raw ID', () => {
    expect(parseEntity('36v0')).toEqual({ ok: true, value: 4294967259 })
    expect(parseEntity(' 5 ')).toEqual({ ok: true, value: 5 })
    expect(parseEntity('nope').ok).toBe(false)
  })

  test('formats JSON over several lines for editing', () => {
    expect(draftOf(buildTree(registry, 'Unknown', { a: 1 }))).toBe('{\n  "a": 1\n}')
    expect(draftOf(buildTree(registry, 'Unknown', null))).toBe('null')
  })

  test('keeps a list of plain values on one line', () => {
    expect(formatJson({ a: [1, 2], b: [{ c: 'x' }], d: {} })).toBe(
      '{\n  "a": [1, 2],\n  "b": [\n    {\n      "c": "x"\n    }\n  ],\n  "d": {}\n}',
    )
  })
})
