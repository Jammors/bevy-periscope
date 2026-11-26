import { describe, expect, test } from 'bun:test'
import { stepHighlight } from './ComponentPicker'

describe('stepHighlight', () => {
  test('goes to the first option on ↓ and the last on ↑ from none', () => {
    expect(stepHighlight(-1, 1, 5)).toBe(0)
    expect(stepHighlight(-1, -1, 5)).toBe(4)
  })

  test('wraps round at either end', () => {
    expect(stepHighlight(4, 1, 5)).toBe(0)
    expect(stepHighlight(0, -1, 5)).toBe(4)
  })
})
