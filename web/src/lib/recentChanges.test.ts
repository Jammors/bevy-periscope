import { describe, expect, test } from 'bun:test'
import { changedKeys, countChanges, fingerprints } from './recentChanges'

describe('changedKeys', () => {
  const first = fingerprints(new Map<string, unknown>([['a', { x: 1 }], ['b', 'same']]))

  test('finds nothing on the first read', () => {
    expect(changedKeys(undefined, first)).toEqual([])
  })

  test('finds the keys whose values differ by content', () => {
    const next = fingerprints(new Map<string, unknown>([['a', { x: 2 }], ['b', 'same']]))
    expect(changedKeys(first, next)).toEqual(['a'])
  })

  test('treats an equal value read again as unchanged', () => {
    const again = fingerprints(new Map<string, unknown>([['a', { x: 1 }], ['b', 'same']]))
    expect(changedKeys(first, again)).toEqual([])
  })

  test("doesn't count a key the last read didn't have", () => {
    const grown = fingerprints(new Map<string, unknown>([['a', { x: 1 }], ['b', 'same'], ['c', 1]]))
    expect(changedKeys(first, grown)).toEqual([])
  })
})

test('countChanges adds one per change and keeps other counts', () => {
  const counts = countChanges(new Map([['a', 1], ['b', 4]]), ['a', 'c'])
  expect([...counts]).toEqual([
    ['a', 2],
    ['b', 4],
    ['c', 1],
  ])
})
