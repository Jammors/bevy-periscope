import { describe, expect, test } from 'bun:test'
import { DEFAULT_SOURCE } from '@/map/positionSource'
import { pickGeoSource, plotBounds, plotEntities, toLngLat } from './geo'

const entity = (key: string, x: number, y: number) => ({
  key,
  id: 1,
  position: [x, y, 0] as [number, number, number],
})

describe('toLngLat', () => {
  test('reads x as longitude and y as latitude', () => {
    expect(toLngLat([-3, 51, 0])).toEqual([-3, 51])
  })

  test('can swap them, for data stored the other way round', () => {
    expect(toLngLat([51, -3, 0], true)).toEqual([-3, 51])
  })

  test('accepts the limits and refuses anything past them', () => {
    expect(toLngLat([180, 90, 0])).toEqual([180, 90])
    expect(toLngLat([180.1, 0, 0])).toBeUndefined()
    expect(toLngLat([0, -90.1, 0])).toBeUndefined()
  })

  test('swapping changes which values are valid', () => {
    expect(toLngLat([120, 10, 0])).toEqual([120, 10])
    expect(toLngLat([120, 10, 0], true)).toBeUndefined()
  })
})

describe('plotEntities', () => {
  test('counts what it could not plot, rather than placing it wrongly', () => {
    const plot = plotEntities([entity('a', 1, 2), entity('b', 500, 2)])

    expect(plot.entities.map(({ key }) => key)).toEqual(['a'])
    expect(plot.skipped).toBe(1)
  })

  test('gives each feature its place in the plotted list', () => {
    const plot = plotEntities([entity('bad', 500, 0), entity('a', 1, 2), entity('b', 3, 4)])

    expect(plot.collection.features.map((feature) => feature.properties)).toEqual([
      { key: 'a', index: 0, color: '' },
      { key: 'b', index: 1, color: '' },
    ])
    expect(plot.collection.features[1].geometry.coordinates).toEqual([3, 4])
  })
})

describe('parent links', () => {
  const child = (key: string, x: number, parentKey: string) => ({ ...entity(key, x, 0), parentKey })

  test('joins each entity to its parent', () => {
    const { links } = plotEntities([entity('a', 1, 0), child('b', 2, 'a')])

    expect(links.features.map(({ geometry }) => geometry.coordinates)).toEqual([
      [
        [2, 0],
        [1, 0],
      ],
    ])
  })

  test('crosses the 180° line rather than going the long way round', () => {
    const { links } = plotEntities([
      entity('samoa', -172, 0),
      child('fiji', 178, 'samoa'),
      entity('fiji2', 178, 0),
      child('samoa2', -172, 'fiji2'),
    ])

    expect(links.features.map(({ geometry }) => geometry.coordinates)).toEqual([
      [
        [178, 0],
        [188, 0],
      ],
      [
        [-172, 0],
        [-182, 0],
      ],
    ])
  })

  test('leaves a link of exactly half a turn alone', () => {
    const { links } = plotEntities([entity('a', -90, 0), child('b', 90, 'a')])

    expect(links.features[0].geometry.coordinates).toEqual([
      [90, 0],
      [-90, 0],
    ])
  })

  test('skips a parent that is not on the map', () => {
    const { links } = plotEntities([entity('far', 500, 0), child('b', 2, 'far'), child('c', 3, 'gone')])

    expect(links.features).toEqual([])
  })
})

test('colours each feature', () => {
  const plot = plotEntities([entity('a', 1, 2)], false, (key) => `colour of ${key}`)

  expect(plot.collection.features[0].properties).toMatchObject({ color: 'colour of a' })
})

describe('pickGeoSource', () => {
  const source = (component: string, path = '') => ({ component, path, count: 1 })

  test('prefers a source named like coordinates', () => {
    const detected = [source('bevy::Transform', 'translation'), source('game::GeoPosition')]
    expect(pickGeoSource(detected)).toMatchObject({ component: 'game::GeoPosition' })
  })

  test('looks at field names too', () => {
    const detected = [source('game::Other'), source('game::Site', 'location')]
    expect(pickGeoSource(detected)).toMatchObject({ component: 'game::Site' })
  })

  test('matches whole words, so translation is not a latitude', () => {
    expect(pickGeoSource([source('bevy::Transform', 'translation')])).toBe(DEFAULT_SOURCE)
  })

  test('ignores the module path, which says nothing about the data', () => {
    expect(pickGeoSource([source('geometry::Thing')])).toBe(DEFAULT_SOURCE)
  })

  test('falls back to the default source', () => {
    expect(pickGeoSource([])).toBe(DEFAULT_SOURCE)
  })
})

describe('plotBounds', () => {
  test('has nothing to fit without points', () => {
    expect(plotBounds([])).toBeUndefined()
  })

  test('surrounds every point', () => {
    const { entities } = plotEntities([entity('a', 10, -20), entity('b', -30, 40)])
    expect(plotBounds(entities)).toEqual([
      [-30, -20],
      [10, 40],
    ])
  })

  test('crosses the 180° line when that is the short way round', () => {
    const { entities } = plotEntities([
      entity('fiji', 178, -18),
      entity('samoa', -172, -14),
      entity('tonga', -175, -21),
    ])
    expect(plotBounds(entities)).toEqual([
      [178, -21],
      [188, -14],
    ])
  })

  test('stays within the world when the widest gap is at the 180° line', () => {
    const { entities } = plotEntities([entity('a', -60, 0), entity('b', 60, 0), entity('c', 0, 0)])
    expect(plotBounds(entities)).toEqual([
      [-60, 0],
      [60, 0],
    ])
  })

  test('has no size for a single point', () => {
    const { entities } = plotEntities([entity('a', 179, 5)])
    expect(plotBounds(entities)).toEqual([
      [179, 5],
      [179, 5],
    ])
  })
})
