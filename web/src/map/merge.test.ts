import { describe, expect, test } from 'bun:test'
import { mergeOnScreen } from '@/map/merge'

describe('mergeOnScreen', () => {
  const screens = [
    { x: 1, y: 1 },
    { x: 3, y: 2 },
    { x: 5, y: 3 },
    { x: 50, y: 50 },
  ]
  const colors = ['red', 'blue', 'blue', 'red']

  test('merges points in one cell, and leaves a point alone in its cell', () => {
    const merged = mergeOnScreen(screens, [0, 1, 2, 3], (i) => colors[i], 10, 100, 100)

    expect(merged.singles).toEqual([3])
    expect(merged.markers).toEqual([{ x: 3, y: 2, count: 3, color: 'blue' }])
  })

  test('finds the marker under a point on screen', () => {
    const merged = mergeOnScreen(screens, [0, 1, 2, 3], (i) => colors[i], 10, 100, 100)

    expect(merged.markerAt({ x: 9, y: 9 })?.count).toBe(3)
    expect(merged.markerAt({ x: 50, y: 50 })).toBeUndefined()
  })

  test('only looks at the points it is given', () => {
    const merged = mergeOnScreen(screens, [0, 3], (i) => colors[i], 10, 100, 100)

    expect(merged.singles.toSorted()).toEqual([0, 3])
    expect(merged.markers).toEqual([])
  })
})
