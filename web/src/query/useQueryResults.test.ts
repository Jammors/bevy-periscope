import { describe, expect, test } from 'bun:test'
import { failedState, type QueryResults, retryDelay } from './useQueryResults'
import { EMPTY_QUERY } from './model'

const timeout = new DOMException('The operation timed out.', 'TimeoutError')
const results: QueryResults = { query: EMPTY_QUERY, rows: [], total: 0, page: 0, pageCount: 1, durationMs: 5, idChars: 3, nameChars: 28, pollDelayMs: 1000 }

describe('a live query after a timeout', () => {
  test('runs again, rather than stopping for good', () => {
    expect(retryDelay(timeout, 1000)).toBe(1000)
  })

  test('keeps showing the last results meanwhile', () => {
    expect(failedState({ loading: true, results }, timeout, true)).toEqual({ loading: false, results })
  })

  test("shows the timeout, not the last results, for a new query, page or run, as they're another's", () => {
    expect(failedState({ loading: true, results }, timeout, false)).toEqual({ loading: false, error: String(timeout) })
  })

  test("stops on other errors, or when live refresh is off", () => {
    expect(retryDelay(new Error('refused'), 1000)).toBeUndefined()
    expect(retryDelay(timeout, 0)).toBeUndefined()
    expect(failedState({ loading: true, results }, new Error('refused'), true)).toEqual({ loading: false, error: 'Error: refused' })
  })
})
