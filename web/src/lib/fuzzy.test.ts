import { describe, expect, test } from 'bun:test'
import { fuzzyMatch } from './fuzzy'

function rank(search: string, texts: string[]) {
  return texts
    .map((text) => ({ text, match: fuzzyMatch(search, text) }))
    .filter(({ match }) => match !== undefined)
    .toSorted((a, b) => b.match!.score - a.match!.score)
    .map(({ text }) => text)
}

describe('fuzzyMatch', () => {
  test('ignores case, and matches everything when empty', () => {
    expect(fuzzyMatch('PLAY', 'Player')?.indices).toEqual([0, 1, 2, 3])
    expect(fuzzyMatch('  ', 'Player')).toEqual({ score: 0, indices: [] })
  })

  test('needs the letters in order', () => {
    expect(fuzzyMatch('xyz', 'Player')).toBeUndefined()
    expect(fuzzyMatch('rp', 'Player')).toBeUndefined()
  })

  test('ranks a start above a word above the middle above scattered letters', () => {
    expect(rank('form', ['Platform', 'Transform Form', 'Former', 'f_o_r_m'])).toEqual([
      'Former',
      'Transform Form',
      'Platform',
      'f_o_r_m',
    ])
  })

  test('prefers word starts when the letters are scattered', () => {
    expect(fuzzyMatch('gt', 'GlobalTransform')?.indices).toEqual([0, 6])
    expect(rank('gt', ['GlobalTransform', 'Tag Target'])).toEqual(['GlobalTransform', 'Tag Target'])
  })

  test('finds words across a type path', () => {
    expect(fuzzyMatch('ecs name', 'bevy_ecs::name::Name')?.indices).toEqual([5, 6, 7, 10, 11, 12, 13])
    expect(fuzzyMatch('ecsname', 'bevy_ecs::name::Name')?.indices).toEqual([5, 6, 7, 10, 11, 12, 13])
  })
})
