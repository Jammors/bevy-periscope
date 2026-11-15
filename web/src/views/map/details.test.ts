import { describe, expect, test } from 'bun:test'
import { detailLines, roundDecimals } from './details'

describe('roundDecimals', () => {
  test('rounds long decimals, leaving whole numbers and other values alone', () => {
    expect(roundDecimals({ x: 412.38475012, y: 3, name: 'a', list: [0.1234567] })).toEqual({
      x: 412.385,
      y: 3,
      name: 'a',
      list: [0.123],
    })
  })
})

describe('detailLines', () => {
  test('writes each field on a line, with small nested values spelled out', () => {
    expect(
      detailLines({
        translation: { x: 12.5, y: 0, z: -3.25 },
        rotation: { x: 0, y: 0.38268343, z: 0, w: 0.9238795 },
        scale: { x: 1, y: 1, z: 1 },
      }),
    ).toEqual(['translation x 12.5 y 0 z -3.25', 'rotation x 0 y 0.383 z 0 w 0.924', 'scale x 1 y 1 z 1'])
  })

  test('keeps a plain value, a list and a deep value to one line', () => {
    expect(detailLines('Mess Hall')).toEqual(['Mess Hall'])
    expect(detailLines([1, 2, 3])).toEqual(['[1, 2, 3]'])
    expect(detailLines({ inventory: Array.from({ length: 9 }, () => 1), deep: { a: { b: 1 } } })).toEqual([
      'inventory [9 items]',
      'deep {…}',
    ])
  })

  test('shows a few fields, and says how many more', () => {
    const value = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`f${i}`, i]))
    expect(detailLines(value)).toEqual(['f0 0', 'f1 1', 'f2 2', 'f3 3', 'f4 4', '… 2 more'])
  })
})
