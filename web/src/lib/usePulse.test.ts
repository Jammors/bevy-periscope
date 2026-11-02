import { describe, expect, test } from 'bun:test'
import { pulseAt } from './usePulse'

describe('pulseAt', () => {
  test('starts small and visible', () => {
    expect(pulseAt(0)).toEqual({ spread: 0, opacity: 0.9 })
  })

  test('grows quickly, then settles', () => {
    expect(pulseAt(1200).spread).toBeCloseTo(0.75)
  })

  test('has faded out by the end of a cycle', () => {
    expect(pulseAt(2399).opacity).toBeLessThan(0.01)
  })

  test('repeats', () => {
    expect(pulseAt(2400 * 3 + 600)).toEqual(pulseAt(600))
  })
})
