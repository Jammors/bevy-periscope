import { describe, expect, test } from 'bun:test'
import {
  defaultValue,
  encodeVariant,
  expectedVariants,
  getAt,
  hidesFields,
  labelVectors,
  readVariant,
  renameVariants,
  setAt,
  shrinksList,
} from './edit'
import type { Registry } from './registry'
import { ref, registry, struct } from './testSchema'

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

describe('labelVectors', () => {
  const vectors: Registry = {
    ...registry,
    Quat: struct('Quat', { w: ref('f32'), x: ref('f32'), y: ref('f32'), z: ref('f32') }),
    Transform: struct('Transform', { rotation: ref('Quat'), translation: ref('Vec3') }),
  }

  test('names a vector inside a wrapper', () => {
    expect(labelVectors(vectors, 'Position', [1, 2, 3])).toEqual({ x: 1, y: 2, z: 3 })
  })

  test('keeps a quaternion in array order, not schema order', () => {
    expect(labelVectors(vectors, 'Quat', [1, 2, 3, 4])).toEqual({ x: 1, y: 2, z: 3, w: 4 })
  })

  test('names vectors nested inside a struct', () => {
    const value = { rotation: [0, 0, 0, 1], translation: [1, 2, 3] }

    expect(labelVectors(vectors, 'Transform', value)).toEqual({
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      translation: { x: 1, y: 2, z: 3 },
    })
  })

  test('leaves an array alone when its length does not match', () => {
    expect(labelVectors(vectors, 'Vec3', [1, 2])).toEqual([1, 2])
  })

  test('leaves other values and unknown types alone', () => {
    expect(labelVectors(vectors, 'Health', { current: 1, max: 2 })).toEqual({ current: 1, max: 2 })
    expect(labelVectors(vectors, 'Unknown', [1, 2, 3])).toEqual([1, 2, 3])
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

describe('values', () => {
  test('notices a shortened list, even when nested', () => {
    expect(shrinksList(['a', 'b'], ['a'])).toBe(true)
    expect(shrinksList({ a: [{ b: [1, 2] }] }, { a: [{ b: [1] }] })).toBe(true)
    expect(shrinksList(['a'], ['a', 'b'])).toBe(false)
    expect(shrinksList({ a: 1 }, {})).toBe(false)
    expect(shrinksList('a', 'b')).toBe(false)
  })

  test('swaps a nested value without touching the original', () => {
    const root = { a: [{ b: 1 }, { b: 2 }], c: 3 }
    expect(setAt(root, ['a', 1, 'b'], 9)).toEqual({ a: [{ b: 1 }, { b: 9 }], c: 3 })
    expect(root.a[1].b).toBe(2)
    expect(setAt(root, [], 'all')).toBe('all')
  })

  test('reads a nested value, or undefined past the end', () => {
    const root = { a: [{ b: 1 }] }
    expect(getAt(root, ['a', 0, 'b'])).toBe(1)
    expect(getAt(root, [])).toBe(root)
    expect(getAt(root, ['x', 'y'])).toBeUndefined()
  })

  test('detects fields serde leaves out', () => {
    const hidden: Registry = { ...registry, Hidden: struct('Hidden', { items: ref('String'), secret: ref('i32') }) }
    expect(hidesFields(hidden, 'Hidden', { items: '' })).toBe(true)
    expect(hidesFields(hidden, 'Hidden', { items: '', secret: 1 })).toBe(false)
  })
})
