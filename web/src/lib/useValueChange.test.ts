import { describe, expect, test } from 'bun:test'
import { countStep } from './useValueChange'

describe('countStep', () => {
  test('starts at the old value and ends on the new one exactly', () => {
    expect(countStep(10, 20, 0)).toBe('10')
    expect(countStep(10, 20, 1)).toBe('20')
    expect(countStep(0.1, 0.30000000000000004, 1)).toBe('0.30000000000000004')
  })

  test('keeps whole numbers whole, and decimals steady, along the way', () => {
    expect(countStep(10, 20, 0.5)).toMatch(/^\d+$/)
    expect(countStep(1.5, 2.25, 0.5)).toMatch(/^\d\.\d\d$/)
    expect(countStep(0.1, 0.30000000000000004, 0.5)).toMatch(/^0\.\d{6}$/)
  })
})
