import { describe, expect, test } from 'bun:test'
import { mergedColor } from '@/map/globeStyle'

describe('mergedColor', () => {
  test('takes the colour of the slot with the most points, and the last when no other wins', () => {
    expect(mergedColor(['red', 'green', 'grey'])).toEqual([
      'case',
      ['all', ['>=', ['get', 'slot0'], ['get', 'slot1']], ['>=', ['get', 'slot0'], ['get', 'slot2']]],
      'red',
      ['all', ['>=', ['get', 'slot1'], ['get', 'slot0']], ['>=', ['get', 'slot1'], ['get', 'slot2']]],
      'green',
      'grey',
    ])
  })
})
