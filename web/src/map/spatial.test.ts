import { describe, expect, test } from 'bun:test'
import {
  bestPlane,
  categorize,
  fitView,
  focusView,
  formatUnits,
  gridLines,
  gridStep,
  nearestPoint,
  parentIndexes,
  OTHER_CATEGORY,
  placeLabels,
  project,
  searchEntities,
  toScreen,
  toWorld,
  type SpatialEntity,
  worldCoordinates,
  zoomAt,
} from './spatial'

const entity = (position: [number, number, number]): SpatialEntity => ({ key: '1', id: 1, position })

describe('planes', () => {
  test('uses XY for a flat 2D world', () => {
    expect(bestPlane([entity([0, -5, 0]), entity([1, 5, 0])])).toBe('xy')
  })

  test('uses XZ for a ground plane', () => {
    expect(bestPlane([entity([0, 0, -5]), entity([1, 0, 5])])).toBe('xz')
  })

  test('flips Y so that up stays up', () => {
    expect(project(entity([1, 2, 3]), 'xy')).toEqual({ x: 1, y: -2 })
    expect(project(entity([1, 2, 3]), 'xz')).toEqual({ x: 1, y: 3 })
  })
})

describe('fitView', () => {
  const points = [
    { x: -10, y: 0 },
    { x: 10, y: 0 },
  ]

  test('fits points inside the padded area, centred', () => {
    const view = fitView(points, 240, 240, 20)

    expect(toScreen(points[0], view)).toEqual({ x: 20, y: 120 })
    expect(toScreen(points[1], view)).toEqual({ x: 220, y: 120 })
  })

  test('survives a single point and an empty world', () => {
    expect(toScreen({ x: 5, y: 5 }, fitView([{ x: 5, y: 5 }], 100, 100)).x).toBe(50)
    expect(fitView([], 100, 100)).toEqual({ scale: 1, offsetX: 50, offsetY: 50 })
  })

  test('handles very large worlds', () => {
    const many = Array.from({ length: 200_000 }, (_, i) => ({ x: i, y: i }))

    expect(fitView(many, 100, 100).scale).toBeGreaterThan(0)
  })
})

describe('zoomAt', () => {
  test('keeps the point under the cursor in place', () => {
    const view = { scale: 2, offsetX: 10, offsetY: 20 }
    const at = { x: 50, y: 60 }
    const world = { x: (at.x - view.offsetX) / view.scale, y: (at.y - view.offsetY) / view.scale }

    expect(toScreen(world, zoomAt(view, 3, at))).toEqual(at)
  })
})

describe('nearestPoint', () => {
  const view = { scale: 1, offsetX: 0, offsetY: 0 }
  const points = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]

  test('finds the closest point in range', () => {
    expect(nearestPoint(points, view, { x: 8, y: 0 })).toBe(1)
  })

  test('finds nothing out of range', () => {
    expect(nearestPoint(points, view, { x: 100, y: 100 })).toBeUndefined()
  })
})

describe('toWorld', () => {
  test('reverses toScreen', () => {
    const view = { scale: 2, offsetX: 5, offsetY: -3 }

    expect(toWorld(toScreen({ x: 7, y: 9 }, view), view)).toEqual({ x: 7, y: 9 })
  })
})

describe('gridStep', () => {
  test('rounds up to a readable 1, 2 or 5 step', () => {
    expect(gridStep(1)).toBe(100)
    expect(gridStep(0.5)).toBe(200)
    expect(gridStep(0.2)).toBe(500)
    expect(gridStep(0.1)).toBe(1000)
  })

  test('keeps lines at least the minimum apart, at any zoom', () => {
    for (const scale of [0.001, 0.37, 1, 8, 123]) {
      expect(gridStep(scale) * scale).toBeGreaterThanOrEqual(79.99)
      expect(gridStep(scale) * scale).toBeLessThan(250)
    }
  })

  test('works when zoomed far in', () => {
    expect(gridStep(1000)).toBeCloseTo(0.1)
  })
})

describe('gridLines', () => {
  test('lists multiples of the step in range', () => {
    expect(gridLines(-25, 25, 10)).toEqual([-20, -10, 0, 10, 20])
  })

  test('stays on exact multiples for fractional steps', () => {
    expect(gridLines(0, 0.5, 0.1).map(formatUnits)).toEqual(['0', '0.1', '0.2', '0.3', '0.4', '0.5'])
  })
})

describe('formatUnits', () => {
  test('removes floating-point noise', () => {
    expect(formatUnits(0.1 + 0.2)).toBe('0.3')
    expect(formatUnits(500)).toBe('500')
  })
})

describe('worldCoordinates', () => {
  test('reverses the screen flip for XY', () => {
    expect(worldCoordinates({ x: 1, y: -2 }, 'xy')).toMatchObject({ second: 'y', secondValue: 2 })
  })

  test('names Z on the ground plane', () => {
    expect(worldCoordinates({ x: 1, y: 2 }, 'xz')).toMatchObject({ second: 'z', secondValue: 2 })
  })
})

describe('placeLabels', () => {
  const at = (index: number, x: number, y: number, name = 'Unit') => ({
    index,
    name,
    screen: { x, y },
  })

  test('skips a label that would overlap one already placed', () => {
    const placed = placeLabels([at(0, 10, 50), at(1, 12, 52), at(2, 10, 200)], 500, 500)

    expect(placed.map(({ index }) => index)).toEqual([0, 2])
  })

  test('skips labels that would run off screen', () => {
    expect(placeLabels([at(0, 495, 50)], 500, 500)).toEqual([])
  })

  test('gives earlier entries priority, such as the selection', () => {
    const placed = placeLabels([at(5, 12, 52), at(0, 10, 50)], 500, 500)

    expect(placed.map(({ index }) => index)).toEqual([5])
  })
})

describe('searchEntities', () => {
  const named = (name?: string): SpatialEntity => ({ key: name ?? 'x', id: 1, name, position: [0, 0, 0] })
  const list = [named('Unit 10'), named('Unit 1'), named('Base'), named()]

  test('matches part of a name, ignoring case, with exact matches first', () => {
    expect(searchEntities(list, 'unit 1').map(({ name }) => name)).toEqual(['Unit 1', 'Unit 10'])
  })

  test('finds nothing for empty text', () => {
    expect(searchEntities(list, '  ')).toEqual([])
  })

  test('limits results', () => {
    expect(searchEntities(list, 'u', 1)).toHaveLength(1)
  })
})

describe('focusView', () => {
  test('centres the point', () => {
    const view = focusView({ x: 10, y: 20 }, { scale: 2, offsetX: 0, offsetY: 0 }, 100, 100)

    expect(toScreen({ x: 10, y: 20 }, view)).toEqual({ x: 50, y: 50 })
  })

  test('zooms in if needed, but never out', () => {
    const base = { scale: 0.1, offsetX: 0, offsetY: 0 }

    expect(focusView({ x: 0, y: 0 }, base, 100, 100).scale).toBe(1)
    expect(focusView({ x: 0, y: 0 }, { ...base, scale: 3 }, 100, 100).scale).toBe(3)
  })
})

describe('categorize', () => {
  const row = (entity: number, ...present: string[]) => ({
    entity,
    components: {},
    has: { 'g::Common': present.includes('Common'), 'g::Rare': present.includes('Rare') },
  })
  const registry = {
    'g::Common': { typePath: 'g::Common', shortPath: 'Common', kind: 'Struct' },
    'g::Rare': { typePath: 'g::Rare', shortPath: 'Rare', kind: 'Struct' },
  }

  test('labels an entity by its rarest component', () => {
    const { labels } = categorize([row(1, 'Common'), row(2, 'Common', 'Rare'), row(3, 'Common')], registry)

    expect(labels.get('1')).toBe('Common')
    expect(labels.get('2')).toBe('Rare')
  })

  test('uses Other for entities with no app components', () => {
    expect(categorize([row(1)], registry).labels.get('1')).toBe(OTHER_CATEGORY)
  })

  test('builds a legend, largest first with Other last', () => {
    const { legend } = categorize([row(1), row(2, 'Common'), row(3, 'Common'), row(4, 'Common', 'Rare')], registry)

    expect(legend).toEqual([
      { label: 'Common', count: 2 },
      { label: 'Rare', count: 1 },
      { label: OTHER_CATEGORY, count: 1 },
    ])
  })

  test('folds types past the colour limit into Other', () => {
    const types = Array.from({ length: 9 }, (_, i) => `g::T${i}`)
    const rows = types.map((type, i) => ({ entity: i, components: {}, has: { [type]: true } }))

    expect(categorize(rows, {}).legend.map(({ label }) => label)).toHaveLength(8)
    expect(categorize(rows, {}).legend.at(-1)?.label).toBe(OTHER_CATEGORY)
  })
})

describe('parentIndexes', () => {
  test('finds each parent, ignoring those not on the map', () => {
    const entity = (key: string, parentKey?: string) => ({
      key,
      id: 1,
      position: [0, 0, 0] as [number, number, number],
      parentKey,
    })
    expect(parentIndexes([entity('a'), entity('b', 'a'), entity('c', 'gone')])).toEqual([-1, 0, -1])
  })
})
