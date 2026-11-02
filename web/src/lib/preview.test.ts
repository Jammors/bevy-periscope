import { describe, expect, test } from 'bun:test'
import { valuePreview } from './preview'

describe('valuePreview', () => {
  test('shows primitives as they are, without quotes on strings', () => {
    expect(valuePreview(3)).toBe('3')
    expect(valuePreview('Unit 3')).toBe('Unit 3')
    expect(valuePreview(false)).toBe('false')
    expect(valuePreview(null)).toBe('null')
    expect(valuePreview(2n ** 60n)).toBe('1152921504606846976')
  })

  test('lists the first fields of an object', () => {
    expect(valuePreview({ current: 4, max: 100 })).toBe('current 4 · max 100')
  })

  test('marks objects with more fields than it shows', () => {
    expect(valuePreview({ a: 1, b: 2, c: 3, d: 4 })).toBe('a 1 · b 2 · c 3 · …')
  })

  test('summarises nested values', () => {
    expect(valuePreview({ items: [1, 2], stats: { a: 1 } })).toBe('items [2] · stats {…}')
  })

  test('lists the first items of an array', () => {
    expect(valuePreview([1, 2, 3])).toBe('[1, 2, 3]')
    expect(valuePreview([1, 2, 3, 4])).toBe('[1, 2, 3, …]')
  })

  test('handles empty values', () => {
    expect(valuePreview({})).toBe('')
    expect(valuePreview([])).toBe('[]')
  })
})
