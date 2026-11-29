import { describe, expect, test } from 'bun:test'
import { settleFailure, toState } from './useLoad'

const load = async () => 1
const timeout = new DOMException('The operation timed out.', 'TimeoutError')

describe('settleFailure', () => {
  test('keeps the last data after a timed-out reload, so live refresh carries on', () => {
    expect(settleFailure({ load, attempt: 1, data: 7 }, load, 2, timeout)).toEqual({ load, attempt: 2, data: 7 })
  })

  test('fails on a timeout with nothing loaded yet, or on any other error', () => {
    expect(settleFailure(undefined, load, 0, timeout).error).toContain('timed out')
    expect(settleFailure({ load, attempt: 1, data: 7 }, load, 2, new Error('refused')).error).toBe('Error: refused')
  })
})

describe('toState', () => {
  test('shows what a first load has reported so far', () => {
    expect(toState(undefined, load, 0, 3)).toEqual({ status: 'loading', data: 3 })
    expect(toState(undefined, load, 0)).toEqual({ status: 'loading' })
  })

  test('keeps the last whole result while a reload reports, rather than a rough one', () => {
    expect(toState({ load, attempt: 0, data: 7 }, load, 1, 3)).toEqual({ status: 'loading', data: 7 })
  })
})
