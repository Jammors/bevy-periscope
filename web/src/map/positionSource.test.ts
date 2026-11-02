import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_SOURCE,
  findPointPaths,
  loadSource,
  rankSources,
  readPoint,
  saveSource,
} from './positionSource'

describe('readPoint', () => {
  test('reads a geo Point or Coord', () => {
    expect(readPoint({ x: 1, y: 2 })).toEqual([1, 2, 0])
  })

  test('reads three dimensions', () => {
    expect(readPoint({ x: 1, y: 2, z: 3 })).toEqual([1, 2, 3])
    expect(readPoint([1, 2, 3])).toEqual([1, 2, 3])
  })

  test('reads a two-item array', () => {
    expect(readPoint([1, 2])).toEqual([1, 2, 0])
  })

  test('reads the translation from a matrix', () => {
    expect(readPoint([1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 8, 9])).toEqual([7, 8, 9])
  })

  test('maps longitude to x and latitude to y, under any common name', () => {
    expect(readPoint({ lat: 51, lng: -3 })).toEqual([-3, 51, 0])
    expect(readPoint({ latitude: 51, longitude: -3 })).toEqual([-3, 51, 0])
    expect(readPoint({ Lat: 51, Lon: -3 })).toEqual([-3, 51, 0])
  })

  test('rejects anything else', () => {
    expect(readPoint(5)).toBeUndefined()
    expect(readPoint(null)).toBeUndefined()
    expect(readPoint([1, 2, 3, 4])).toBeUndefined()
    expect(readPoint(['a', 'b'])).toBeUndefined()
    expect(readPoint({ x: 1 })).toBeUndefined()
    expect(readPoint({ current: 1, max: 2 })).toBeUndefined()
  })
})

describe('findPointPaths', () => {
  test('finds a position at the root', () => {
    expect(findPointPaths({ x: 1, y: 2 })).toEqual([''])
  })

  test('finds nested positions by path', () => {
    expect(findPointPaths({ label: 'a', location: { lat: 1, lng: 2 } })).toEqual(['location'])
  })

  test('finds a translation but not a scale or rotation', () => {
    const transform = { rotation: [0, 0, 0, 1], scale: [1, 1, 1], translation: [1, 2, 3] }

    expect(findPointPaths(transform)).toEqual(['translation'])
  })

  test('finds nothing in plain data', () => {
    expect(findPointPaths({ current: 1, max: 100 })).toEqual([])
  })

  test('stops at a depth limit', () => {
    expect(findPointPaths({ a: { b: { c: { d: { x: 1, y: 2 } } } } })).toEqual([])
  })
})

describe('rankSources', () => {
  test('counts sources across samples, most common first', () => {
    const position = { x: 1, y: 2 }

    expect(
      rankSources([{ 'a::Rare': position, 'a::Common': position }, { 'a::Common': position }]),
    ).toEqual([
      { component: 'a::Common', path: '', count: 2 },
      { component: 'a::Rare', path: '', count: 1 },
    ])
  })
})

describe('storage', () => {
  function memory() {
    const items = new Map<string, string>()
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    }
  }

  test('remembers a choice for each app', () => {
    const storage = memory()
    const source = { component: 'a::Position', path: 'location' }

    saveSource('http://one', source, storage)

    expect(loadSource('http://one', storage)).toEqual(source)
    expect(loadSource('http://two', storage)).toEqual(DEFAULT_SOURCE)
  })

  test('falls back when saved data is damaged', () => {
    const storage = memory()
    storage.setItem('periscope-position:http://one', 'not json')

    expect(loadSource('http://one', storage)).toEqual(DEFAULT_SOURCE)
  })

  test('falls back when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
    }

    expect(loadSource('http://one', blocked)).toEqual(DEFAULT_SOURCE)
  })
})
