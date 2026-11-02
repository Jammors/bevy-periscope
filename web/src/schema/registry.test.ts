import { describe, expect, test } from 'bun:test'
import { componentTypes, type Registry, resolveComponent, shortName } from './registry'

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
