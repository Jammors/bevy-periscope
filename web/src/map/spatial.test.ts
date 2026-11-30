import { describe, expect, test } from 'bun:test'
import type { BrpClient, CallResult } from '@/brp/client'
import type { QueryRow } from '@/brp/world'
import { SPLIT_ROWS } from '@/brp/parts'
import {
  bestPlane,
  categorize,
  emptyReason,
  fitView,
  focusView,
  formatTypeList,
  formatUnits,
  gridLines,
  gridStep,
  hiddenMessage,
  listEntityTypes,
  listSpatial,
  nearestPoint,
  NO_FILTER,
  parentIndexes,
  OTHER_CATEGORY,
  parseTypeList,
  placeLabels,
  project,
  searchEntities,
  toggled,
  toScreen,
  toWorld,
  type SpatialEntity,
  type TypeMap,
  withoutHidden,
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
  const registry = {
    'g::Common': { typePath: 'g::Common', shortPath: 'Common', kind: 'Struct' },
    'g::Rare': { typePath: 'g::Rare', shortPath: 'Rare', kind: 'Struct' },
  }
  const holders = (common: string[], rare: string[] = []) =>
    new Map([
      ['g::Common', common],
      ['g::Rare', rare],
    ])

  test('labels an entity by its rarest component', () => {
    const { labels } = categorize(['1', '2', '3'], holders(['1', '2', '3'], ['2']), registry)

    expect(labels.get('1')).toBe('Common')
    expect(labels.get('2')).toBe('Rare')
  })

  test('breaks a tie between equally rare components by type path', () => {
    const { labels } = categorize(['1'], holders(['1'], ['1']), registry)

    expect(labels.get('1')).toBe('Common')
  })

  test('uses Other for entities with no app components', () => {
    expect(categorize(['1'], holders([]), registry).labels.get('1')).toBe(OTHER_CATEGORY)
  })

  test('counts only plotted entities when ranking rarity', () => {
    // Off the map Rare is common, but on it Rare is the rarer of the two.
    const { labels } = categorize(['1', '2'], holders(['1', '2'], ['2', '7', '8', '9']), registry)

    expect(labels.get('2')).toBe('Rare')
    expect(labels.has('7')).toBe(false)
  })

  test('builds a legend, largest first with Other last', () => {
    const { legend } = categorize(['1', '2', '3', '4'], holders(['2', '3', '4'], ['4']), registry)

    expect(legend).toEqual([
      { label: 'Common', count: 2 },
      { label: 'Rare', count: 1 },
      { label: OTHER_CATEGORY, count: 1 },
    ])
  })

  test('orders types with the same count by name', () => {
    const { legend } = categorize(['1', '2'], holders(['2'], ['1']), registry)

    expect(legend.map(({ label }) => label)).toEqual(['Common', 'Rare'])
  })

  test('folds types past the colour limit into Other', () => {
    const types = new Map(Array.from({ length: 9 }, (_, i) => [`g::T${i}`, [String(i)]]))
    const plotted = [...types.values()].flat()

    expect(categorize(plotted, types, {}).legend.map(({ label }) => label)).toHaveLength(8)
    expect(categorize(plotted, types, {}).legend.at(-1)?.label).toBe(OTHER_CATEGORY)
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

/** Records the params of each call, and answers every query with no rows. */
function recordingClient(): BrpClient & { params: unknown[] } {
  const params: unknown[] = []
  return {
    params,
    call: async <T,>(_method: string, methodParams?: unknown) => {
      params.push(methodParams)
      return [] as T
    },
    callAll: async <T,>(_method: string, paramsList: unknown[]) => {
      params.push(...paramsList)
      return paramsList.map(() => ({ ok: true, value: [] }) as CallResult<T>)
    },
    watch: async () => {},
  }
}

describe('entity filters', () => {
  const source = { component: 'g::Position', path: '' }
  const filter = { with: ['g::Unit'], without: ['g::Dead'] }

  test('leave the query alone when empty', async () => {
    const client = recordingClient()
    await listSpatial(client, {}, source, NO_FILTER)
    expect(client.params.at(-1)).not.toHaveProperty('filter')
  })

  test('are sent with the query, for BRP to apply', async () => {
    const client = recordingClient()
    await listSpatial(client, {}, source, filter)
    expect(client.params.at(-1)).toMatchObject({ filter })
  })

  test('narrow the types too, so the legend counts what is shown', async () => {
    const client = recordingClient()
    const registry = {
      'g::Boss': { typePath: 'g::Boss', shortPath: 'Boss', kind: 'Struct', reflectTypes: ['Component'] },
    }
    await listEntityTypes(client, registry, source.component, filter)
    expect(client.params).toEqual([
      { data: {}, filter: { with: ['g::Position', 'g::Unit'], without: ['g::Dead'] } },
      { data: {}, filter: { with: ['g::Position', 'g::Unit'], without: ['g::Dead'] } },
      { data: {}, filter: { with: ['g::Position', 'g::Unit', 'g::Boss'], without: ['g::Dead'] } },
    ])
  })

  test('round-trip through the URL', () => {
    expect(parseTypeList(formatTypeList(['a::B', 'c::D<e::F>']))).toEqual(['a::B', 'c::D<e::F>'])
    expect(formatTypeList([])).toBeUndefined()
    expect(parseTypeList(undefined)).toEqual([])
  })
})

describe('hiding types from the legend', () => {
  const entities = [1, 2, 3].map((id): SpatialEntity => ({ key: String(id), id, position: [0, 0, 0] }))
  const types: TypeMap = {
    labels: new Map([
      ['1', 'Boss'],
      ['2', 'Drone'],
      ['3', OTHER_CATEGORY],
    ]),
    legend: [],
  }

  test('takes out the hidden types', () => {
    expect(withoutHidden(entities, types, ['Drone', OTHER_CATEGORY]).map(({ id }) => id)).toEqual([1])
  })

  test('keeps everything until the types have loaded', () => {
    expect(withoutHidden(entities, undefined, ['Drone'])).toBe(entities)
  })

  test('toggles a type', () => {
    expect(toggled(['Boss'], 'Drone')).toEqual(['Boss', 'Drone'])
    expect(toggled(['Boss', 'Drone'], 'Boss')).toEqual(['Drone'])
  })
})

describe('emptyReason', () => {
  const filter = { with: ['g::Unit'], without: [] }

  test('blames the filter when the query found nothing', () => {
    expect(emptyReason(0, 0, filter)).toBe('filtered')
    expect(hiddenMessage('filtered')?.title).toBe('No entities match')
  })

  test('blames the legend when it hid everything that loaded', () => {
    expect(emptyReason(4, 0, NO_FILTER)).toBe('hidden')
  })

  test('leaves the view to explain a world with nothing to plot', () => {
    expect(emptyReason(0, 0, NO_FILTER)).toBe('none')
    expect(emptyReason(4, 2, NO_FILTER)).toBe('none')
    expect(hiddenMessage('none')).toBeUndefined()
  })
})

describe('listEntityTypes', () => {
  const component = (typePath: string) => ({ typePath, shortPath: typePath.split('::')[1], kind: 'Struct', reflectTypes: ['Component'] })
  const registry = { 'g::Common': component('g::Common'), 'g::Rare': component('g::Rare') }
  /** Entities 1 to 4 have a position. All but 4 have Common, and 2 has Rare too. 9 has no position. */
  const holders: Record<string, number[]> = { 'g::Common': [1, 2, 3, 9], 'g::Rare': [2] }

  function client(failing?: string): BrpClient & { params: unknown[] } {
    const params: unknown[] = []
    return {
      params,
      // Every entity with a position: 1 to 4.
      call: async <T,>(_method: string, item?: unknown) => {
        params.push(item)
        return [1, 2, 3, 4].map((entity): QueryRow => ({ entity, components: {} })) as T
      },
      callAll: async <T,>(_method: string, paramsList: unknown[]) =>
        paramsList.map((item) => {
          params.push(item)
          const [, type] = (item as { filter: { with: string[] } }).filter.with
          if (failing && type === failing) return { ok: false, error: new Error('rejected') } as CallResult<T>
          const ids = type ? holders[type] : [1, 2, 3, 4]
          return { ok: true, value: ids.map((entity): QueryRow => ({ entity, components: {} })) } as CallResult<T>
        }),
      watch: async () => {},
    }
  }

  test('asks for each type separately, and only for entities with a position', async () => {
    const fake = client()
    await listEntityTypes(fake, registry, 'g::Position')
    expect(fake.params).toEqual([
      // The plotted entities, then the survey that plans the type queries.
      { data: {}, filter: { with: ['g::Position'], without: [] } },
      { data: {}, filter: { with: ['g::Position'], without: [] } },
      { data: {}, filter: { with: ['g::Position', 'g::Common'], without: [] } },
      { data: {}, filter: { with: ['g::Position', 'g::Rare'], without: [] } },
    ])
  })

  test('uses the entities the view plotted, rather than reading them again', async () => {
    const fake = client()
    const { labels } = await listEntityTypes(fake, registry, 'g::Position', NO_FILTER, 4, [1, 2])
    const idReads = fake.params.filter((item) => Bun.deepEquals(item, { data: {}, filter: { with: ['g::Position'], without: [] } }))
    // Only the survey's.
    expect(idReads).toHaveLength(1)
    expect(Object.fromEntries(labels)).toEqual({ '1': 'Common', '2': 'Rare' })
  })

  test('labels each plotted entity by its rarest type', async () => {
    const { labels } = await listEntityTypes(client(), registry, 'g::Position')
    expect(Object.fromEntries(labels)).toEqual({ '1': 'Common', '2': 'Rare', '3': 'Common', '4': OTHER_CATEGORY })
  })

  test('leaves out a type BRP rejects, rather than failing the legend', async () => {
    const { labels } = await listEntityTypes(client('g::Rare'), registry, 'g::Position')
    expect(labels.get('2')).toBe('Common')
  })
  /**
   * A world too large to answer in one go, where entities 1 to 4 are as above and the rest
   * follow the same pattern: all but every fourth have Common, and every fourth from 2 has
   * Rare. It answers as BRP would, including `without` filters.
   */
  function largeWorld(): BrpClient & { params: unknown[] } {
    const params: unknown[] = []
    const ids = Array.from({ length: SPLIT_ROWS * 2 }, (_, i) => i + 1)
    const has = (entity: number, type: string) =>
      type === 'g::Position' || (type === 'g::Common' && entity % 4 !== 0) || (type === 'g::Rare' && entity % 4 === 2)
    const query = (filter: { with: string[]; without: string[] }) =>
      ids
        .filter((entity) => filter.with.every((type) => has(entity, type)))
        .filter((entity) => !filter.without.some((type) => has(entity, type)))
        .map((entity): QueryRow => ({ entity, components: {} }))
    return {
      params,
      call: async <T,>(_method: string, item?: unknown) => {
        params.push(item)
        return query((item as { filter: { with: string[]; without: string[] } }).filter) as T
      },
      callAll: async <T,>(method: string, paramsList: unknown[]) =>
        paramsList.map((item) => {
          if (method === 'world.list_components') {
            const { entity } = item as { entity: number }
            return { ok: true, value: ['g::Position', 'g::Common', 'g::Rare'].filter((type) => has(entity, type)) }
          }
          params.push(item)
          return { ok: true, value: query((item as { filter: { with: string[]; without: string[] } }).filter) }
        }) as CallResult<T>[],
      watch: async () => {},
    }
  }

  test('on a large world, asks for the entities without a type most have, with the same labels', async () => {
    const fake = largeWorld()
    const { labels } = await listEntityTypes(fake, registry, 'g::Position', NO_FILTER, SPLIT_ROWS * 2, [1, 2, 3, 4])
    expect(fake.params).toContainEqual({ data: {}, filter: { with: ['g::Position'], without: ['g::Common'] } })
    expect(fake.params).toContainEqual({ data: {}, filter: { with: ['g::Position', 'g::Rare'], without: [] } })
    expect(Object.fromEntries(labels)).toEqual({ '1': 'Common', '2': 'Rare', '3': 'Common', '4': OTHER_CATEGORY })
  })
})
