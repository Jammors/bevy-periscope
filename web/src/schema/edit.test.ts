import { describe, expect, test } from 'bun:test'
import {
  defaultValue,
  editableFields,
  encodeVariant,
  expectedVariants,
  initialDraft,
  parseDraft,
  readVariant,
  renameVariants,
  type EditableField,
} from './edit'
import type { Registry, SchemaType } from './registry'

const ref = (typePath: string) => ({ type: { $ref: `#/$defs/${typePath}` } })

function primitive(typePath: string, type: string): SchemaType {
  return { typePath, shortPath: typePath, kind: 'Value', type }
}

function struct(typePath: string, properties: SchemaType['properties']): SchemaType {
  return { typePath, shortPath: typePath, kind: 'Struct', properties }
}

function tuple(typePath: string, prefixItems: SchemaType['prefixItems'], reflectTypes: string[] = []) {
  return { typePath, shortPath: typePath, kind: 'TupleStruct', prefixItems, reflectTypes }
}

const registry: Registry = {
  f32: primitive('f32', 'float'),
  u32: primitive('u32', 'uint'),
  i32: primitive('i32', 'int'),
  bool: primitive('bool', 'boolean'),
  String: primitive('String', 'string'),
  Vec3: struct('Vec3', { x: ref('f32'), y: ref('f32'), z: ref('f32') }),
  Health: struct('Health', { current: ref('f32'), max: ref('f32') }),
  Nested: struct('Nested', { health: ref('Health'), active: ref('bool') }),
  Renamed: struct('Renamed', { primary_weapon: ref('String'), hidden_ticks: ref('u32') }),
  Unmatched: struct('Unmatched', { ammo_count: ref('u32'), armor: ref('f32') }),
  Skipped: struct('Skipped', {
    ammo_count: ref('u32'),
    armor: ref('f32'),
    hidden_ticks: ref('u32'),
  }),
  Position: tuple('Position', [ref('Vec3')]),
  Wrapper: tuple('Wrapper', [ref('f32')]),
  Pair: tuple('Pair', [ref('f32'), ref('String')]),
  Name: tuple('Name', [ref('String')], ['Serialize']),
  Inventory: struct('Inventory', { items: ref('Items') }),
  Items: { typePath: 'Items', shortPath: 'Items', kind: 'List' },
  Faction: {
    typePath: 'Faction',
    shortPath: 'Faction',
    kind: 'Enum',
    oneOf: [
      { shortPath: 'Neutral' },
      { shortPath: 'Player', kind: 'Struct', properties: { team: ref('u32') } },
      { shortPath: 'Enemy', kind: 'Tuple', prefixItems: [ref('String')] },
    ],
  },
  Stance: {
    typePath: 'Stance',
    shortPath: 'Stance',
    kind: 'Enum',
    reflectTypes: ['Serialize'],
    oneOf: [
      { shortPath: 'OnGuard' },
      { shortPath: 'Attacking', kind: 'Struct', properties: { target_id: ref('u32') } },
    ],
  },
  'core::option::Option<u32>': {
    typePath: 'core::option::Option<u32>',
    shortPath: 'Option<u32>',
    kind: 'Enum',
    reflectTypes: ['Serialize'],
    oneOf: [{ shortPath: 'None' }, { shortPath: 'Some', kind: 'Tuple', prefixItems: [ref('u32')] }],
  },
}

describe('editableFields', () => {
  test('finds each field of a struct', () => {
    expect(editableFields(registry, 'Health', { current: 1, max: 2 })).toMatchObject([
      { kind: 'number', label: 'current', path: '.current', value: 1, integer: false },
      { kind: 'number', label: 'max', path: '.max', value: 2 },
    ])
  })

  test('reads nested structs and marks booleans', () => {
    const fields = editableFields(registry, 'Nested', { health: { current: 1, max: 2 }, active: true })

    expect(fields.map((field) => field.path)).toEqual(['.health.current', '.health.max', '.active'])
    expect(fields[0].label).toBe('health.current')
    expect(fields[2].kind).toBe('boolean')
  })

  test('maps a serde case change to the Rust name and keeps hidden fields safe', () => {
    expect(editableFields(registry, 'Renamed', { primaryWeapon: 'Bow' })).toMatchObject([
      { kind: 'string', label: 'primaryWeapon', path: '.primary_weapon' },
    ])
  })

  test('falls back to whole-value JSON for a name it cannot match', () => {
    const fields = editableFields(registry, 'Unmatched', { ammo: 1, armor: 2 })

    expect(fields).toMatchObject([{ kind: 'json', path: '', resetsHidden: false }])
  })

  test('warns when whole-value JSON would reset a skipped field', () => {
    const fields = editableFields(registry, 'Skipped', { ammo: 1, armor: 2 })

    expect(fields).toMatchObject([{ kind: 'json', path: '', resetsHidden: true }])
  })

  test('unwraps single-field tuples, with a path through the field', () => {
    expect(editableFields(registry, 'Wrapper', 5)).toMatchObject([
      { kind: 'number', path: '.0', label: '' },
    ])
  })

  test('uses JSON at the inner path when a value does not match its schema', () => {
    expect(editableFields(registry, 'Position', [1, 2, 3])).toMatchObject([
      { kind: 'json', path: '.0', value: [1, 2, 3] },
    ])
  })

  test('addresses the fields of a longer tuple by index', () => {
    expect(editableFields(registry, 'Pair', [1, 'a']).map((field) => field.path)).toEqual([
      '.0',
      '.1',
    ])
  })

  test('keeps a serde tuple whole, since it has its own format', () => {
    expect(editableFields(registry, 'Name', 'Unit 1')).toMatchObject([{ kind: 'json', path: '' }])
  })

  test('uses JSON for lists, at their own path', () => {
    expect(editableFields(registry, 'Inventory', { items: ['a'] })).toMatchObject([
      { kind: 'json', path: '.items', label: 'items', value: ['a'] },
    ])
  })

  test('uses JSON for an unregistered type', () => {
    expect(editableFields(registry, 'Unknown', 1)).toMatchObject([{ kind: 'json', path: '' }])
  })
})

describe('enum fields', () => {
  test('offers every variant with a template for its data', () => {
    const [field] = editableFields(registry, 'Faction', 'Neutral')

    expect(field).toMatchObject({
      kind: 'enum',
      current: 'Neutral',
      variants: [
        { name: 'Neutral' },
        { name: 'Player', template: { team: 0 } },
        { name: 'Enemy', template: '' },
      ],
    })
  })

  test('reads the variant out of a value holding data', () => {
    expect(editableFields(registry, 'Faction', { Player: { team: 2 } })).toMatchObject([
      { kind: 'enum', current: 'Player' },
    ])
  })

  test('keeps the spelling the app uses when only the case differs', () => {
    const [field] = editableFields(registry, 'Stance', 'on_guard')

    expect(field).toMatchObject({ kind: 'enum', current: 'on_guard' })
    expect(field.kind === 'enum' && field.variants[0].name).toBe('on_guard')
  })

  test('adds a renamed serde variant it cannot match', () => {
    const [field] = editableFields(registry, 'Stance', { charging: { targetId: 1 } })

    expect(field.kind === 'enum' && field.variants.map(({ name }) => name)).toEqual([
      'charging',
      'OnGuard',
      'Attacking',
    ])
  })

  test('uses JSON for a plain enum value it cannot read', () => {
    expect(editableFields(registry, 'Faction', 5)).toMatchObject([{ kind: 'json' }])
    expect(editableFields(registry, 'Faction', 'Unknown')).toMatchObject([{ kind: 'json' }])
  })

  test('uses JSON for Option, whose values are unwrapped', () => {
    expect(editableFields(registry, 'core::option::Option<u32>', 5)).toMatchObject([
      { kind: 'json' },
    ])
  })
})

describe('defaultValue', () => {
  test('fills structs from their field types', () => {
    expect(defaultValue(registry, 'Health')).toEqual({ current: 0, max: 0 })
    expect(defaultValue(registry, 'Nested')).toEqual({
      health: { current: 0, max: 0 },
      active: false,
    })
  })

  test('uses the first variant of an enum, and empty lists', () => {
    expect(defaultValue(registry, 'Faction')).toBe('Neutral')
    expect(defaultValue(registry, 'Inventory')).toEqual({ items: [] })
  })

  test('is null for an unknown type', () => {
    expect(defaultValue(registry, 'Unknown')).toBeNull()
  })
})

describe('variants', () => {
  test('reads and writes the two value shapes', () => {
    expect(readVariant('A')).toEqual({ name: 'A' })
    expect(readVariant({ B: 1 })).toEqual({ name: 'B', data: 1 })
    expect(readVariant({ A: 1, B: 2 })).toBeUndefined()
    expect(encodeVariant('A')).toBe('A')
    expect(encodeVariant('B', 1)).toEqual({ B: 1 })
  })

  test('finds the real names in a rejection', () => {
    const message = 'unknown variant `Attacking`, expected one of `on_guard`, `charging`, `stunned`'

    expect(expectedVariants(message)).toEqual(['on_guard', 'charging', 'stunned'])
    expect(expectedVariants('some other error')).toEqual([])
  })

  test('keeps data templates by declaration order, past an added current variant', () => {
    const variants = [
      { name: 'charging', template: { targetId: 1 } },
      { name: 'OnGuard' },
      { name: 'Attacking', template: { target_id: 0 } },
    ]

    expect(renameVariants(variants, ['on_guard', 'charging'])).toEqual([
      { name: 'on_guard', template: undefined },
      { name: 'charging', template: { target_id: 0 } },
    ])
  })
})

describe('parseDraft', () => {
  function number(integer: boolean, unsigned: boolean): EditableField {
    return { kind: 'number', label: 'a', path: '.a', value: 1, integer, unsigned }
  }

  test('parses numbers and rejects other text', () => {
    expect(parseDraft(number(false, false), ' 2.5 ')).toEqual({ ok: true, value: 2.5 })
    expect(parseDraft(number(false, false), 'abc')).toMatchObject({ ok: false })
    expect(parseDraft(number(false, false), '"1"')).toMatchObject({ ok: false })
  })

  test('requires whole numbers for integer fields', () => {
    expect(parseDraft(number(true, false), '2.5')).toMatchObject({ ok: false })
    expect(parseDraft(number(true, false), '-2')).toEqual({ ok: true, value: -2 })
  })

  test('rejects negative numbers for unsigned fields', () => {
    expect(parseDraft(number(true, true), '-2')).toMatchObject({ ok: false })
  })

  test('keeps very large integers exact', () => {
    expect(parseDraft(number(true, true), '18446744073709551615')).toEqual({
      ok: true,
      value: 18446744073709551615n,
    })
  })

  test('keeps strings as typed', () => {
    const field: EditableField = { kind: 'string', label: 'a', path: '', value: '' }

    expect(parseDraft(field, ' 1 ')).toEqual({ ok: true, value: ' 1 ' })
  })

  test('parses JSON and reports invalid text', () => {
    const field: EditableField = {
      kind: 'json',
      label: 'a',
      path: '',
      value: null,
      resetsHidden: false,
    }

    expect(parseDraft(field, '{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
    expect(parseDraft(field, '{oops')).toMatchObject({ ok: false })
  })
})

describe('initialDraft', () => {
  test('formats JSON for reading', () => {
    const field: EditableField = {
      kind: 'json',
      label: 'a',
      path: '',
      value: { a: 1 },
      resetsHidden: false,
    }

    expect(initialDraft(field)).toBe('{\n  "a": 1\n}')
  })
})
