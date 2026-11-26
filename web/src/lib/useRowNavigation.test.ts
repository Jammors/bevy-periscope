import { describe, expect, test } from 'bun:test'
import { pendingTarget } from './useRowNavigation'

describe('pendingTarget', () => {
  test('waits for the first or last row while a page loads', () => {
    expect(pendingTarget('first', [])).toEqual({ key: undefined, expired: false })
    expect(pendingTarget('last', ['1v0', '2v0'])).toEqual({ key: '2v0', expired: false })
  })

  test('waits for a row that is listed but not yet rendered', () => {
    expect(pendingTarget('2v0', ['1v0', '2v0'])).toEqual({ key: '2v0', expired: false })
  })

  test('stops waiting for a row the list does not have', () => {
    expect(pendingTarget('5v0', ['7v0', '8v0']).expired).toBe(true)
  })
})
