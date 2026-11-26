import { describe, expect, test } from 'bun:test'
import { canSerialize, componentTypes, fieldOutline, groupByCrate, kindLabel, pickerGroups, matchesName, type Registry, resolveAmong, resolveComponent, shortName, unreadableParts } from './registry'

function type(typePath: string, shortPath: string, reflectTypes: string[]) {
  return { typePath, shortPath, kind: 'Struct', reflectTypes }
}

const registry: Registry = {
  'game::Health': type('game::Health', 'Health', ['Component']),
  'game::Clock': type('game::Clock', 'Clock', ['Component', 'Resource']),
  'game::Plain': type('game::Plain', 'Plain', ['Default']),
  'a::Tag': type('a::Tag', 'Tag', ['Component']),
  'b::Tag': type('b::Tag', 'Tag', ['Component']),
}

test('kindLabel shortens tuple structs and handles unknown types', () => {
  expect(kindLabel(registry, 'game::Health')).toBe('STRUCT')
  expect(kindLabel({ a: { typePath: 'a', shortPath: 'a', kind: 'TupleStruct' } }, 'a')).toBe('TUPLE')
  expect(kindLabel(registry, 'game::Unknown')).toBe('UNKNOWN')
})

test('shortName falls back to the full path', () => {
  expect(shortName(registry, 'game::Health')).toBe('Health')
  expect(shortName(registry, 'game::Unknown')).toBe('game::Unknown')
})

test('componentTypes leaves out resources and non-components', () => {
  expect(componentTypes(registry).map((entry) => entry.typePath)).toEqual([
    'game::Health',
    'a::Tag',
    'b::Tag',
  ])
})

describe('matchesName', () => {
  test('matches the short name or full path, ignoring case', () => {
    expect(matchesName(registry, 'game::Clock', 'clo')).toBe(true)
    expect(matchesName(registry, 'game::Clock', 'GAME::')).toBe(true)
  })

  test('matches a type missing from the registry by its path', () => {
    expect(matchesName(registry, 'other::Thing', 'thing')).toBe(true)
  })

  test('ignores surrounding spaces and treats empty text as a match', () => {
    expect(matchesName(registry, 'game::Clock', ' clock ')).toBe(true)
    expect(matchesName(registry, 'game::Clock', '')).toBe(true)
  })

  test('rejects text that matches neither', () => {
    expect(matchesName(registry, 'game::Clock', 'health')).toBe(false)
  })
})

describe('groupByCrate', () => {
  const crateRegistry: Registry = {
    'bevy_time::Time': { ...type('bevy_time::Time', 'Time', []), crateName: 'bevy_time' },
    'zeta::Score': { ...type('zeta::Score', 'Score', []), crateName: 'zeta' },
    'alpha::Clock': { ...type('alpha::Clock', 'Clock', []), crateName: 'alpha' },
    'alpha::Lives': { ...type('alpha::Lives', 'Lives', []), crateName: 'alpha' },
  }
  const items = Object.keys(crateRegistry).map((typePath) => ({ typePath }))

  test('places non-engine crates first, each sorted by name', () => {
    expect(groupByCrate(crateRegistry, items).map((group) => group.crate)).toEqual([
      'alpha',
      'zeta',
      'bevy_time',
    ])
  })

  test('keeps a crate\'s items together', () => {
    expect(groupByCrate(crateRegistry, items)[0].items).toEqual([
      { typePath: 'alpha::Clock' },
      { typePath: 'alpha::Lives' },
    ])
  })

  test('marks bevy crates as engine crates', () => {
    const engine = groupByCrate(crateRegistry, items).map((group) => group.engine)

    expect(engine).toEqual([false, false, true])
  })

  test('falls back to the type path for unregistered types', () => {
    expect(groupByCrate({}, [{ typePath: 'other::Thing' }])[0].crate).toBe('other')
  })
})

describe('canSerialize', () => {
  const ref = (typePath: string) => ({ type: { $ref: `#/$defs/${typePath}` } })
  const value = (typePath: string, reflectTypes: string[]) => ({
    typePath,
    shortPath: typePath,
    kind: 'Value',
    reflectTypes,
  })
  const object = (typePath: string, fields: object) => ({
    typePath,
    shortPath: typePath,
    kind: 'Struct',
    ...fields,
  })
  const serdeRegistry: Registry = {
    f32: value('f32', ['Serialize']),
    Opaque: value('Opaque', ['Component']),
    Plain: object('Plain', { properties: { a: ref('f32') } }),
    Serde: object('Serde', { reflectTypes: ['Serialize'], properties: { a: ref('Opaque') } }),
    Holder: object('Holder', { properties: { a: ref('f32'), b: ref('Opaque') } }),
    Nested: object('Nested', { items: ref('Holder') }),
    Loop: object('Loop', { properties: { next: ref('Loop'), a: ref('f32') } }),
    Maybe: { ...object('Maybe', { oneOf: [ref('Opaque')] }), kind: 'Enum' },
    HoldsMaybe: object('HoldsMaybe', { properties: { a: ref('Maybe') } }),
  }

  test('accepts serde types and structs of them', () => {
    expect(canSerialize(serdeRegistry, 'f32')).toBe(true)
    expect(canSerialize(serdeRegistry, 'Plain')).toBe(true)
  })

  test('trusts a type with its own serde support over its fields', () => {
    expect(canSerialize(serdeRegistry, 'Serde')).toBe(true)
  })

  test('rejects opaque types without serde and anything holding one', () => {
    expect(canSerialize(serdeRegistry, 'Opaque')).toBe(false)
    expect(canSerialize(serdeRegistry, 'Holder')).toBe(false)
    expect(canSerialize(serdeRegistry, 'Nested')).toBe(false)
  })

  test('handles types that refer to themselves', () => {
    expect(canSerialize(serdeRegistry, 'Loop')).toBe(true)
  })

  test('assumes an enum is readable, since it depends on the active variant', () => {
    expect(canSerialize(serdeRegistry, 'Maybe')).toBe(true)
    expect(canSerialize(serdeRegistry, 'HoldsMaybe')).toBe(true)
  })

  test('assumes an unregistered type is readable', () => {
    expect(canSerialize(serdeRegistry, 'Unknown')).toBe(true)
  })
})

describe('pickerGroups', () => {
  const entry = (typePath: string, crateName: string) => ({
    ...type(typePath, typePath.split('::')[1], ['Component']),
    crateName,
  })
  const crates: Registry = {
    'bevy_a::Thing': entry('bevy_a::Thing', 'bevy_a'),
    'game::Health': entry('game::Health', 'game'),
    'game::Boss': entry('game::Boss', 'game'),
  }

  test('lists the app first, with each crate sorted by name', () => {
    const { groups } = pickerGroups(crates, '')

    expect(groups.map(({ crate }) => crate)).toEqual(['game', 'bevy_a'])
    expect(groups[0].items.map(({ shortPath }) => shortPath)).toEqual(['Boss', 'Health'])
  })

  test('filters by name and by crate', () => {
    expect(pickerGroups(crates, 'hea').groups[0].items).toHaveLength(1)
    expect(pickerGroups(crates, 'bevy_a').groups.map(({ crate }) => crate)).toEqual(['bevy_a'])
  })

  test('drops empty crates', () => {
    expect(pickerGroups(crates, 'nothing')).toEqual({ groups: [], hidden: 0 })
  })

  test('caps a long list and says how many are hidden', () => {
    const many: Registry = Object.fromEntries(
      Array.from({ length: 70 }, (_, i) => [`game::C${i}`, entry(`game::C${i}`, 'game')]),
    )
    const { groups, hidden } = pickerGroups(many, '')

    expect(groups[0].items).toHaveLength(60)
    expect(hidden).toBe(10)
  })
})

describe('resolveComponent', () => {
  test('accepts a full path or unique short name', () => {
    expect(resolveComponent(registry, 'Health')).toBe('game::Health')
    expect(resolveComponent(registry, 'a::Tag')).toBe('a::Tag')
  })

  test('rejects ambiguous and unknown names', () => {
    expect(resolveComponent(registry, 'Tag')).toBeUndefined()
    expect(resolveComponent(registry, 'Nope')).toBeUndefined()
  })
})

describe('unreadableParts and fieldOutline', () => {
  const ref = (typePath: string) => ({ type: { $ref: `#/$defs/${typePath}` } })
  const opaque: Registry = {
    'a::Handle': { typePath: 'a::Handle', shortPath: 'Handle', kind: 'Value' },
    'a::Seed': { typePath: 'a::Seed', shortPath: 'Seed', kind: 'Value', reflectTypes: ['Serialize'] },
    'alloc::string::String': { typePath: 'alloc::string::String', shortPath: 'String', kind: 'Value', reflectTypes: ['Serialize'] },
    'Vec<a::Handle>': { typePath: 'Vec<a::Handle>', shortPath: 'Vec<Handle>', kind: 'List', items: ref('a::Handle') },
    'a::Pair': { typePath: 'a::Pair', shortPath: 'Pair', kind: 'TupleStruct', prefixItems: [ref('a::Seed'), ref('a::Handle')] },
    'a::Telemetry': {
      typePath: 'a::Telemetry',
      shortPath: 'Telemetry',
      kind: 'Struct',
      properties: {
        label: ref('alloc::string::String'),
        handle: ref('a::Handle'),
        spares: ref('Vec<a::Handle>'),
        pair: ref('a::Pair'),
      },
    },
  }

  test('finds every field that has no serde support, however deep', () => {
    expect(unreadableParts(opaque, 'a::Telemetry')).toEqual([
      { field: 'handle', typePath: 'a::Handle' },
      { field: 'spares[]', typePath: 'a::Handle' },
      { field: 'pair.1', typePath: 'a::Handle' },
    ])
  })

  test('blames an opaque type itself, and nothing in a readable one', () => {
    expect(unreadableParts(opaque, 'a::Handle')).toEqual([{ field: '', typePath: 'a::Handle' }])
    expect(unreadableParts(opaque, 'a::Seed')).toEqual([])
  })

  test('outlines fields with their types and whether they read', () => {
    expect(fieldOutline(opaque, 'a::Pair')).toEqual([
      { name: '0', typePath: 'a::Seed', readable: true },
      { name: '1', typePath: 'a::Handle', readable: false },
    ])
    expect(fieldOutline(opaque, 'a::Telemetry').map(({ name, readable }) => [name, readable])).toEqual([
      ['label', true],
      ['handle', false],
      ['spares', false],
      ['pair', false],
    ])
  })
})

describe('resolveAmong', () => {
  const twoConfigs: Registry = {
    'a::Config': type('a::Config', 'Config', ['Resource']),
    'b::Config': type('b::Config', 'Config', ['Resource']),
    'a::Score': type('a::Score', 'Score', ['Resource']),
  }
  const paths = Object.keys(twoConfigs)

  test('resolves a full path, or a short name only one type uses', () => {
    expect(resolveAmong(twoConfigs, paths, 'b::Config')).toBe('b::Config')
    expect(resolveAmong(twoConfigs, paths, 'Score')).toBe('a::Score')
  })

  test('leaves a short name two types share unresolved', () => {
    expect(resolveAmong(twoConfigs, paths, 'Config')).toBeUndefined()
  })
})
