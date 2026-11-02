import { describe, expect, test } from 'bun:test'
import { paginate } from './paginate'

describe('paginate', () => {
  const items = [1, 2, 3, 4, 5]

  test('returns the requested page', () => {
    expect(paginate(items, 1, 2)).toEqual({ rows: [3, 4], page: 1, pageCount: 3 })
  })

  test('returns a short last page', () => {
    expect(paginate(items, 2, 2).rows).toEqual([5])
  })

  test('moves back in range when the list shrinks', () => {
    expect(paginate(items, 9, 2).page).toBe(2)
  })

  test('has one empty page for an empty list', () => {
    expect(paginate([], 0, 2)).toEqual({ rows: [], page: 0, pageCount: 1 })
  })
})
