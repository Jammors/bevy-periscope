import { describe, expect, test } from 'bun:test'
import type { BrpClient, CallResult } from '@/brp/client'
import { BrpError } from '@/brp/client'
import { NAME_COMPONENT, type QueryRow } from '@/brp/world'
import { EMPTY_QUERY, type Query } from './model'
import { listMatches, loadRows, nextPollDelay } from './run'

const HEALTH = 'game::Health'

type Call = { method: string; params: unknown }

function fakeClient(found: QueryRow[], results: CallResult<unknown>[] = []) {
  const calls: Call[] = []
  const client: BrpClient = {
    watch: async () => {},
    call: async <T,>(method: string, params?: unknown) => {
      calls.push({ method, params })
      return found as T
    },
    callAll: async <T,>(method: string, params: unknown[]) => {
      calls.push({ method, params })
      return results as CallResult<T>[]
    },
  }
  return { client, calls }
}

function health(entity: number, current: number): QueryRow {
  return { entity, components: { [HEALTH]: { current } } }
}

describe('listMatches', () => {
  test('fetches only IDs and names when nothing needs values', async () => {
    const { client, calls } = fakeClient([{ entity: 1, components: {} }])
    const query: Query = { ...EMPTY_QUERY, columns: [HEALTH], with: ['game::Boss'], has: ['game::X'] }

    const list = await listMatches(client, query)

    expect(list.hasValues).toBe(false)
    expect(calls[0].params).toEqual({
      data: { option: [NAME_COMPONENT], has: ['game::X'] },
      filter: { with: ['game::Boss'], without: [] },
    })
  })

  test('fetches filtered components once and applies the filter', async () => {
    const { client, calls } = fakeClient([health(1, 5), health(2, 50)])
    const query: Query = {
      ...EMPTY_QUERY,
      columns: [HEALTH],
      filters: [{ component: HEALTH, path: 'current', operator: '<', value: '10' }],
    }

    const list = await listMatches(client, query)

    expect(list.hasValues).toBe(true)
    expect(list.rows.map((row) => row.entity)).toEqual([1])
    expect(calls[0].params).toMatchObject({ data: { option: [NAME_COMPONENT, HEALTH] } })
  })

  test('sorts the matches', async () => {
    const { client } = fakeClient([health(1, 5), health(2, 50)])
    const sort = { component: HEALTH, path: 'current', descending: true }

    const list = await listMatches(client, { ...EMPTY_QUERY, sort })

    expect(list.rows.map((row) => row.entity)).toEqual([2, 1])
  })
})

describe('loadRows', () => {
  const rows = [
    { entity: 1, components: {} },
    { entity: 2, components: {} },
  ]
  const query = { ...EMPTY_QUERY, columns: [HEALTH] }

  test('fills in values and keeps despawned entities empty', async () => {
    const { client } = fakeClient([], [
      { ok: true, value: { components: { [HEALTH]: 1 }, errors: {} } },
      { ok: false, error: new BrpError(-23401, 'gone') },
    ])

    expect(await loadRows(client, query, rows)).toEqual([
      { entity: 1, components: { [HEALTH]: 1 } },
      { entity: 2, components: {} },
    ])
  })

  test('makes no requests without columns', async () => {
    const { client, calls } = fakeClient([])

    await loadRows(client, EMPTY_QUERY, rows)

    expect(calls).toHaveLength(0)
  })
})

describe('nextPollDelay', () => {
  test('uses the interval for fast queries', () => {
    expect(nextPollDelay(1000, 10)).toBe(1000)
  })

  test('backs off for slow queries', () => {
    expect(nextPollDelay(1000, 1000)).toBe(20_000)
  })
})
