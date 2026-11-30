import { describe, expect, setSystemTime, test } from 'bun:test'
import type { BrpClient, CallResult } from '@/brp/client'
import { BrpError } from '@/brp/client'
import {
  IDS_PER_ROUND,
  MAX_PARTS,
  MAX_SAMPLES,
  planOwnParts,
  planParts,
  queryInParts,
  readEach,
  readInParts,
  REMEMBER_MS,
  rememberMatching,
  ROWS_PER_PART,
  SPLIT_ROWS,
} from '@/brp/parts'
import type { QueryRow } from '@/brp/world'

/** Whether an entity with `components` matches a part's filter. */
const matches = (components: string[], filter: { with?: string[]; without?: string[] }) =>
  (filter.with ?? []).every((c) => components.includes(c)) && !(filter.without ?? []).some((c) => components.includes(c))

describe('planParts', () => {
  const candidates = new Set(['a', 'b', 'c'])

  test('splits on a component half the sample has', () => {
    const samples = [['a', 'b'], ['a'], ['b'], ['b', 'c']]
    expect(planParts(samples, 2, candidates)).toEqual([
      { with: ['a'], without: [] },
      { with: [], without: ['a'] },
    ])
  })

  test('makes parts that cover every sample exactly once', () => {
    const samples = Array.from({ length: 24 }, (_, i) =>
      ['a', 'b', 'c'].filter((_, bit) => (i >> bit) & 1),
    )
    const parts = planParts(samples, 4, candidates)
    expect(parts).toHaveLength(4)
    for (const sample of samples) {
      expect(parts.filter((part) => matches(sample, part))).toHaveLength(1)
    }
  })

  test("keeps one part when every sample has the same components", () => {
    expect(planParts([['a'], ['a'], ['a']], 3, candidates)).toEqual([{ with: [], without: [] }])
  })

  test('only splits on candidates', () => {
    expect(planParts([['x'], []], 2, candidates)).toEqual([{ with: [], without: [] }])
  })
})

/**
 * A fake app with `count` entities, where every other one has `game::A`. It answers
 * `world.query` filters as BRP would, and records each query's filter.
 */
function fakeWorld(count: number, componentsOf = (i: number) => (i % 2 ? ['game::A', 'game::P'] : ['game::P'])) {
  const entities = Array.from({ length: count }, (_, i) => ({ entity: i, components: componentsOf(i) }))
  const queries: { with?: string[]; without?: string[] }[] = []
  const query = (params: { data: object; filter?: { with?: string[]; without?: string[] } }): QueryRow[] => {
    queries.push(params.filter ?? {})
    return entities
      .filter(({ components }) => matches(components, params.filter ?? {}))
      .map(({ entity }) => ({ entity, components: {} }))
  }
  const client: BrpClient = {
    call: async <T,>(method: string, params?: unknown) => {
      if (method !== 'world.query') throw new BrpError(-1, method)
      return query(params as Parameters<typeof query>[0]) as T
    },
    callAll: async <T,>(method: string, list: unknown[], onResult?: (result: CallResult<T>, index: number) => void) =>
      list.map((params, index) => {
        const result = (
          method === 'world.list_components'
            ? { ok: true, value: entities[(params as { entity: number }).entity].components }
            : { ok: true, value: query(params as Parameters<typeof query>[0]) }
        ) as CallResult<T>
        onResult?.(result, index)
        return result
      }),
    watch: async () => {},
  }
  return { client, queries }
}

const registry = {
  'game::A': { shortPath: 'A' },
  'game::B': { shortPath: 'B' },
  'game::P': { shortPath: 'P' },
  'bevy::Mesh': { shortPath: 'Mesh' },
} as never

describe('queryInParts', () => {
  test('sends one query on a small world, and only reads its size once', async () => {
    const { client, queries } = fakeWorld(10)
    const params = { data: { option: ['game::P'] } }
    expect(await queryInParts(client, registry, params)).toHaveLength(10)
    expect(await queryInParts(client, registry, params)).toHaveLength(10)
    // The ID read, then the query twice.
    expect(queries).toHaveLength(3)
  })

  test('reads a large world in parts that together return every entity once', async () => {
    const count = SPLIT_ROWS + ROWS_PER_PART
    const { client, queries } = fakeWorld(count)
    const rows = await queryInParts(client, registry, { data: { components: ['game::P'] } })
    expect(new Set(rows.map(({ entity }) => entity)).size).toBe(count)
    expect(rows).toHaveLength(count)
    // In either order, since the smaller part, by the sample, goes first.
    const parts = queries.slice(1)
    expect(parts).toHaveLength(2)
    expect(parts).toContainEqual({ with: ['game::A'], without: [] })
    expect(parts).toContainEqual({ with: [], without: ['game::A'] })
  })

  test('keeps the query’s own filter in every part', async () => {
    const { client, queries } = fakeWorld(SPLIT_ROWS * 2)
    await queryInParts(client, registry, { data: {}, filter: { with: ['game::P'], without: ['game::Z'] } })
    for (const filter of queries) {
      expect(filter.with).toContain('game::P')
      expect(filter.without).toContain('game::Z')
    }
  })

  test('reports each part as it arrives', async () => {
    const count = SPLIT_ROWS + ROWS_PER_PART
    const { client } = fakeWorld(count)
    const parts: number[] = []
    await queryInParts(client, registry, { data: {} }, (rows) => parts.push(rows.length))
    expect(parts).toEqual([count / 2, count / 2])
  })

  test('caps the parts and the sample on a huge world', async () => {
    const { client } = fakeWorld(ROWS_PER_PART * (MAX_PARTS + 10))
    let sampled = 0
    const callAll = client.callAll
    client.callAll = async (method, list, onResult, inFlight) => {
      if (method === 'world.list_components') sampled += list.length
      return callAll(method, list, onResult, inFlight)
    }
    await queryInParts(client, registry, { data: {} })
    expect(sampled).toBe(MAX_SAMPLES)
  })
})

describe('planOwnParts', () => {
  test('covers each entity with one of the components once, and none without', () => {
    const samples = [['a'], ['a', 'b'], ['b'], ['x']]
    const parts = planOwnParts(samples, 4, ['a', 'b'], new Set(['a', 'b', 'x']))
    for (const sample of samples) {
      const matching = parts.filter((part) => matches(sample, part)).length
      expect(matching).toBe(sample.includes('a') || sample.includes('b') ? 1 : 0)
    }
  })
})

describe('readInParts', () => {
  /** A large world: the first quarter is your A, the next your B, and the rest only Bevy's. */
  const count = SPLIT_ROWS * 4
  const kinds = (i: number) =>
    i < count / 4 ? ['game::A', 'game::P'] : i < count / 2 ? ['game::B', 'game::P'] : ['bevy::Mesh', 'game::P']

  test('stops near a budget, and says how many there are in all', async () => {
    const { client } = fakeWorld(count, kinds)
    const read = await readInParts(client, registry, { data: {} }, { maxRows: count / 3 })
    expect(read.complete).toBe(false)
    expect(read.total).toBe(count)
    expect(read.rows.length).toBeLessThan(count)
    expect(read.rows.length).toBeGreaterThan(0)
  })

  test('reads the same parts again when told how many', async () => {
    const { client } = fakeWorld(count, kinds)
    const first = await readInParts(client, registry, { data: {} }, { maxRows: count / 3 })
    const again = await readInParts(client, registry, { data: { option: ['game::P'] } }, { maxParts: first.partsRead })
    expect(again.rows.map(({ entity }) => entity).toSorted()).toEqual(first.rows.map(({ entity }) => entity).toSorted())
  })

  test('reads only entities with one of your components when asked', async () => {
    const { client } = fakeWorld(count, kinds)
    const read = await readInParts(client, registry, { data: {} }, { own: ['game::A', 'game::B'] })
    expect(read.rows).toHaveLength(count / 2)
    expect(read.rows.every(({ entity }) => (entity as number) < count / 2)).toBe(true)
  })
})

describe('readEach', () => {
  /** How many of `results` each entity count comes to, given `count` entities in all. */
  const counts = (results: Awaited<ReturnType<typeof readEach>>, count: number) =>
    results.map((result) => (!result.ok ? undefined : result.lacking ? count - result.ids.length : result.ids.length))

  test('lists the holders of each component on a small world', async () => {
    const { client, queries } = fakeWorld(10)
    const results = await readEach(client, registry, { data: {} }, ['game::A', 'game::P', 'game::B'])
    expect(results.every((result) => result.ok && !result.lacking)).toBe(true)
    expect(counts(results, 10)).toEqual([5, 10, 0])
    // The ID read, then one query each.
    expect(queries).toHaveLength(4)
  })

  test('asks for the entities without a component most of them have', async () => {
    const count = SPLIT_ROWS * 4
    const { client, queries } = fakeWorld(count, (i) => (i < count / 4 ? ['game::A', 'game::P'] : ['game::P']))
    const results = await readEach(client, registry, { data: {} }, ['game::A', 'game::P'])
    expect(results.map((result) => result.ok && result.lacking)).toEqual([false, true])
    expect(counts(results, count)).toEqual([count / 4, count])
    expect(queries).toContainEqual({ with: [], without: ['game::P'] })
  })

  test('keeps the query’s own filter', async () => {
    const count = SPLIT_ROWS * 4
    const { client, queries } = fakeWorld(count)
    const results = await readEach(client, registry, { data: {}, filter: { with: ['game::P'], without: ['game::Z'] } }, [
      'game::A',
      'game::P',
    ])
    for (const filter of queries) {
      expect(filter.with).toContain('game::P')
      expect(filter.without).toContain('game::Z')
    }
    expect(counts(results, count)).toEqual([count / 2, count])
  })

  test('sends small queries together, smallest first, and large ones alone', async () => {
    // A and B each on 40% of the world, C on one entity, which the sample won't find.
    const count = 3 * IDS_PER_ROUND
    const { client } = fakeWorld(count, (i) =>
      i === 0 ? ['game::C', 'game::P'] : i < 0.4 * count ? ['game::A', 'game::P'] : i < 0.8 * count ? ['game::B', 'game::P'] : ['game::P'],
    )
    const rounds: string[][] = []
    const callAll = client.callAll
    client.callAll = async (method, list, onResult, inFlight) => {
      if (method === 'world.query') {
        rounds.push(
          list.map((params) => {
            const { filter } = params as { filter: { with: string[]; without: string[] } }
            return filter.with[0] ?? `!${filter.without[0]}`
          }),
        )
      }
      return callAll(method, list, onResult, inFlight)
    }
    const heard: number[] = []
    const results = await readEach(
      client,
      { ...(registry as object), 'game::C': { shortPath: 'C' } } as never,
      { data: {} },
      ['game::A', 'game::B', 'game::C', 'game::P'],
      { onEach: (_, index) => heard.push(index) },
    )
    expect(rounds).toEqual([['game::C', '!game::P'], ['game::A'], ['game::B']])
    expect(heard).toEqual([2, 3, 0, 1])
    expect(counts(results, count)).toEqual([0.4 * count - 1, 0.4 * count, 1, count])
  })

  test('samples the world again once it has grown or shrunk a lot', async () => {
    const { client, queries } = fakeWorld(SPLIT_ROWS * 2)
    const params = { data: {} }
    const idReads = () => queries.filter((filter) => filter.with?.length === 0 && filter.without?.length === 0).length
    await readEach(client, registry, params, ['game::A'])
    expect(idReads()).toBe(1)
    await readEach(client, registry, params, ['game::A'], { total: SPLIT_ROWS * 2.2 })
    expect(idReads()).toBe(1)
    await readEach(client, registry, params, ['game::A'], { total: SPLIT_ROWS * 3 })
    expect(idReads()).toBe(2)
  })

  test('reports a query that fails, and still answers the rest', async () => {
    const { client } = fakeWorld(10)
    const callAll = client.callAll
    client.callAll = async (method, list, onResult, inFlight) =>
      callAll(method, list, (result, index) => onResult?.(index === 0 ? { ok: false, error: new BrpError(-1, 'no') } : result, index), inFlight)
    const results = await readEach(client, registry, { data: {} }, ['game::A', 'game::P'])
    expect(results).toEqual([{ ok: false }, { ok: true, ids: expect.any(Array), lacking: false }])
  })
})

describe('rememberMatching', () => {
  /** The ID reads a survey of entities with game::A sends: those are the only unfiltered `with` reads. */
  const idReads = (queries: { with?: string[]; without?: string[] }[]) =>
    queries.filter((filter) => filter.with?.join() === 'game::A' && filter.without?.length === 0)

  test('lets the next survey of the same entities use IDs just read, once', async () => {
    const { client, queries } = fakeWorld(10)
    const params = { data: {}, filter: { with: ['game::A'] } }
    rememberMatching(client, params, await client.call<QueryRow[]>('world.query', params))
    queries.length = 0

    // Asks for values too, but matches the same entities.
    await readInParts(client, registry, { data: { components: ['game::A'] } })
    expect(idReads(queries)).toHaveLength(0)
  })

  test('reads them again once they are too old', async () => {
    const { client, queries } = fakeWorld(10)
    const params = { data: {}, filter: { with: ['game::A'] } }
    const start = Date.now()
    rememberMatching(client, params, await client.call<QueryRow[]>('world.query', params))
    queries.length = 0
    setSystemTime(start + REMEMBER_MS + 1)
    try {
      await readInParts(client, registry, params)
    } finally {
      setSystemTime()
    }
    expect(idReads(queries)).toHaveLength(1)
  })
})
