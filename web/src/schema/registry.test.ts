import { describe, expect, test } from 'bun:test'
import { componentTypes, groupByCrate, matchesName, type Registry, resolveComponent, shortName } from './registry'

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
