import { describe, expect, test } from 'bun:test'
import { changedResources, changesIn } from './messageEffects'

describe('changesIn', () => {
  test('shows a log’s new line, and how many old ones it dropped', () => {
    const before = { received: 28, lines: ['b', 'a'] }
    const after = { received: 29, lines: ['c', 'b'] }

    expect(changesIn(before, after)).toEqual(['received: 28 → 29', 'lines + "c"', 'lines 1 removed'])
  })

  test('ignores items that only moved', () => {
    expect(changesIn(['a', 'b'], ['b', 'a'])).toEqual([])
  })

  test('shows nested fields, and fields that appeared or went', () => {
    expect(changesIn({ a: { b: 1 }, gone: 1 }, { a: { b: 2 }, new: true })).toEqual([
      'a.b: 1 → 2',
      'gone removed',
      'new: + true',
    ])
    expect(changesIn(1, 2)).toEqual(['value: 1 → 2'])
  })
})

describe('changedResources', () => {
  test('lists what changed in each resource, additions first', () => {
    const before = new Map<string, unknown>([
      ['game::Log', { count: 1, lines: ['a'] }],
      ['game::Score', 1],
    ])
    const after = new Map<string, unknown>([
      ['game::Log', { count: 2, lines: ['b', 'a'] }],
      ['game::Score', 1],
    ])

    expect(changedResources(before, after)).toEqual([
      { resource: 'game::Log', lines: ['lines + "b"', 'count: 1 → 2'], more: 0 },
    ])
  })

  test('caps the lines for a resource that changed a lot', () => {
    const after = new Map<string, unknown>([['game::Log', ['a', 'b', 'c', 'd', 'e', 'f']]])
    const [change] = changedResources(new Map([['game::Log', []]]), after)

    expect(change.lines).toHaveLength(4)
    expect(change.more).toBe(2)
  })
})
