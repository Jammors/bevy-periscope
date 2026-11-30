import { describe, expect, test } from 'bun:test'
import type { BrpClient, CallResult } from '@/brp/client'
import { countMatching } from '@/brp/parts'
import { DEFAULT_SOURCE } from '@/map/positionSource'
import {
  detectGeoSources,
  geoCandidates,
  distanceKm,
  formatDistance,
  greatCircle,
  measureLine,
  pickGeoSource,
  plotBounds,
  plotEntities,
  plotFrame,
  SPREAD_ZOOM,
  toLngLat,
} from './geo'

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
      { key: 'a', index: 0, color: '', slot: 0 },
      { key: 'b', index: 1, color: '', slot: 0 },
    ])
    expect(plot.collection.features[1].geometry.coordinates).toEqual([3, 4])
  })

  test('gives each feature its colour slot, for merged points to count', () => {
    const plot = plotEntities([entity('a', 1, 2), entity('b', 3, 4)], false, () => '', (key) => (key === 'b' ? 7 : 2))

    expect(plot.collection.features.map(({ properties }) => properties?.slot)).toEqual([2, 7])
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

describe('distanceKm', () => {
  test('measures along the surface', () => {
    // London to Paris is about 344 km.
    expect(distanceKm([-0.1278, 51.5074], [2.3522, 48.8566])).toBeCloseTo(343.9, 0)
    // A quarter of the way round the equator.
    expect(distanceKm([0, 0], [90, 0])).toBeCloseTo(10007.5, 0)
    expect(distanceKm([10, 10], [10, 10])).toBe(0)
  })
})

describe('formatDistance', () => {
  test('gives kilometres and miles, or metres when short', () => {
    expect(formatDistance(1234.4)).toBe('1,234 km · 767 mi')
    expect(formatDistance(0.25)).toBe('250 m · 0.16 mi')
  })
})

describe('greatCircle', () => {
  test('starts and ends at the two places, and bends toward the pole', () => {
    const path = greatCircle([-74, 40.7], [139.7, 35.7], 16)
    expect(path).toHaveLength(17)
    expect(path[0][0]).toBeCloseTo(-74)
    expect(path[0][1]).toBeCloseTo(40.7)
    expect(path.at(-1)![0]).toBeCloseTo(139.7)
    expect(path.at(-1)![1]).toBeCloseTo(35.7)
    // New York to Tokyo goes far north, well above either city.
    expect(Math.max(...path.map(([, lat]) => lat))).toBeGreaterThan(60)
  })

  test('is just the two places when they are the same', () => {
    expect(greatCircle([5, 5], [5, 5])).toEqual([[5, 5], [5, 5]])
  })
})

describe('measureLine', () => {
  test('crosses 180° instead of jumping the long way round', () => {
    // Pacific Station to Samoa Buoy.
    const path = measureLine([178.4, -18], [-171.8, -13.8])
    for (let i = 1; i < path.length; i++) {
      expect(Math.abs(path[i][0] - path[i - 1][0])).toBeLessThan(180)
    }
  })
})

describe('plotFrame', () => {
  const at = (lngLat: [number, number], i: number) =>
    ({ key: String(i), id: i, lngLat }) as Parameters<typeof plotFrame>[0][number]

  test('fits a box round points that are close enough', () => {
    expect(plotFrame([at([-2, 52], 0), at([1, 54], 1)])).toEqual({ bounds: [[-2, 52], [1, 54]] })
  })

  test('centres on where most points are, when a few are far off round the world', () => {
    // Most in England, with a station in Fiji and another in the Americas.
    const england = Array.from({ length: 9 }, (_, i) => at([-2 + i * 0.1, 52 + i * 0.1], i))
    const frame = plotFrame([...england, at([178, -18], 9), at([-90, 30], 10)])
    expect(frame).toMatchObject({ zoom: SPREAD_ZOOM })
    const [lng, lat] = (frame as { center: [number, number] }).center
    expect(lng).toBeGreaterThan(-3)
    expect(lng).toBeLessThan(0)
    expect(lat).toBeGreaterThan(51)
  })
  test('centres across 180° when the points straddle it', () => {
    const lngs = [170, 172, 174, 176, 178, -178, -176, -174, -172, -170]
    const lats = [80, -60, 0, 0, 0, 0, 0, 0, 0, 0]
    const frame = plotFrame(lngs.map((lng, i) => at([lng, lats[i]], i)))
    const [lng] = (frame as { center: [number, number] }).center
    expect(Math.abs(lng)).toBeGreaterThanOrEqual(170)
  })
})

describe('geoCandidates', () => {
  const component = (typePath: string, extra = {}) => ({
    typePath,
    shortPath: typePath.split('::').at(-1) ?? typePath,
    kind: 'Struct',
    reflectTypes: ['Component'],
    ...extra,
  })
  const ref = (typePath: string) => ({ type: { $ref: `#/$defs/${typePath}` } })
  const registry = {
    // Opaque, so only its name says what it holds.
    'g::GeoPoint': component('g::GeoPoint', { kind: 'Value' }),
    'g::Site': component('g::Site', { properties: { label: ref('f32'), location: ref('g::Waypoint') } }),
    'g::Waypoint': { typePath: 'g::Waypoint', shortPath: 'Waypoint', kind: 'Struct', properties: { lat: ref('f64') } },
    'g::Ship': component('g::Ship', { properties: { route: ref('g::Route') } }),
    'g::Route': { typePath: 'g::Route', shortPath: 'Route', kind: 'Struct', properties: { next: ref('g::Waypoint') } },
    'g::Health': component('g::Health', { properties: { current: ref('f32') } }),
    'g::Longitude': { typePath: 'g::Longitude', shortPath: 'Longitude', kind: 'Struct', reflectTypes: ['Resource'] },
    'bevy_picking::PointerLocation': component('bevy_picking::PointerLocation'),
  }

  test('finds your components named for geography, or with such a field, and nothing else', () => {
    expect(geoCandidates(registry as never)).toEqual(['g::GeoPoint', 'g::Ship', 'g::Site'])
  })
})

describe('detectGeoSources', () => {
  const registry = {
    'g::GeoPoint': { typePath: 'g::GeoPoint', shortPath: 'GeoPoint', kind: 'Value', reflectTypes: ['Component'] },
    'g::GeoArea': { typePath: 'g::GeoArea', shortPath: 'GeoArea', kind: 'Value', reflectTypes: ['Component'] },
    'g::Site': {
      typePath: 'g::Site',
      shortPath: 'Site',
      kind: 'Struct',
      reflectTypes: ['Component'],
      properties: { location: { type: { $ref: '#/$defs/f64' } } },
    },
    'g::Health': { typePath: 'g::Health', shortPath: 'Health', kind: 'Struct', reflectTypes: ['Component'] },
  }
  /** GeoPoint on 5 entities, Site on 2, and GeoArea, which isn't a position, on 1. */
  const holders: Record<string, number> = { 'g::GeoPoint': 5, 'g::Site': 2, 'g::GeoArea': 1 }
  const values: Record<string, unknown> = {
    'g::GeoPoint': { x: 1, y: 2 },
    'g::Site': { label: 'Port', location: { lat: 1, lng: 2 } },
    'g::GeoArea': { name: 'Pacific' },
  }

  function client() {
    const calls: { method: string; params: unknown }[] = []
    const fake: BrpClient = {
      call: async () => {
        throw new Error('unused')
      },
      callAll: async <T,>(method: string, list: unknown[]) =>
        list.map((params) => {
          calls.push({ method, params })
          if (method === 'world.query') {
            const [type] = (params as { filter: { with: string[] } }).filter.with
            const ids = Array.from({ length: holders[type] ?? 0 }, (_, entity) => ({ entity, components: {} }))
            return { ok: true, value: ids } as CallResult<T>
          }
          const [type] = (params as { components: string[] }).components
          return { ok: true, value: { components: { [type]: values[type] } } } as CallResult<T>
        }),
      watch: async () => {},
    }
    return { fake, calls }
  }

  test('ranks the position sources in those components by how many entities hold them', async () => {
    const { fake } = client()
    expect(await detectGeoSources(fake, registry as never)).toEqual([
      { component: 'g::GeoPoint', path: '', count: 5 },
      { component: 'g::Site', path: 'location', count: 2 },
    ])
  })

  test('leaves each candidate\'s holders for the read that follows, so it needn\'t read them again', async () => {
    const { fake } = client()
    await detectGeoSources(fake, registry as never)
    // The fake's single calls throw, so this can only count from the remembered IDs.
    expect(await countMatching(fake, registry as never, { data: { components: ['g::GeoPoint'] } })).toBe(5)
  })

  test('asks only about the candidates, and reads one value of each', async () => {
    const { fake, calls } = client()
    await detectGeoSources(fake, registry as never)
    expect(calls.filter(({ method }) => method === 'world.query')).toHaveLength(3)
    expect(calls.filter(({ method }) => method === 'world.get_components')).toHaveLength(3)
    expect(calls.some(({ method }) => method === 'world.list_components')).toBe(false)
  })

  test('picks the same source the full search would', async () => {
    const { fake } = client()
    expect(pickGeoSource(await detectGeoSources(fake, registry as never))).toMatchObject({ component: 'g::GeoPoint', path: '' })
  })

  test('sends nothing when no component has a geographic name', async () => {
    const { fake, calls } = client()
    expect(await detectGeoSources(fake, { 'g::Health': registry['g::Health'] } as never)).toEqual([])
    expect(calls).toHaveLength(0)
  })
})
