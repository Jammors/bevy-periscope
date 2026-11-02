import { describe, expect, test } from 'bun:test'
import { BrpError, createBrpClient } from './client'

type Request = { id: number; method: string; params?: unknown }

function fakeFetch(respond: (request: Request) => unknown) {
  const requests: Request[] = []
  const fetchFn = (async (_url: string, init: RequestInit) => {
    const request = JSON.parse(init.body as string) as Request
    requests.push(request)
    return Response.json({ jsonrpc: '2.0', id: request.id, ...(respond(request) as object) })
  }) as unknown as typeof fetch
  return { fetchFn, requests }
}

describe('createBrpClient', () => {
  test('sends a JSON-RPC request and returns its result', async () => {
    const { fetchFn, requests } = fakeFetch(() => ({ result: ['A'] }))
    const client = createBrpClient('http://brp', fetchFn)

    expect(await client.call('world.list_resources', { x: 1 })).toEqual(['A'])
    expect(requests[0]).toMatchObject({ method: 'world.list_resources', params: { x: 1 } })
  })

  test('gives each request a new id', async () => {
    const { fetchFn, requests } = fakeFetch(() => ({ result: null }))
    const client = createBrpClient('http://brp', fetchFn)

    await client.call('a')
    await client.call('b')

    expect(requests[0].id).not.toBe(requests[1].id)
  })

  test('throws BrpError for a JSON-RPC error', async () => {
    const { fetchFn } = fakeFetch(() => ({ error: { code: -23401, message: 'nope' } }))
    const client = createBrpClient('http://brp', fetchFn)

    const error = await client.call('a').catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BrpError)
    expect(error).toMatchObject({ code: -23401, message: 'nope' })
  })

  test('accepts a falsy result', async () => {
    const { fetchFn } = fakeFetch(() => ({ result: 0 }))

    expect(await createBrpClient('http://brp', fetchFn).call('a')).toBe(0)
  })
})

describe('batch', () => {
  function respondWith(order: (ids: number[]) => number[]) {
    return (async (_url: string, init: RequestInit) => {
      const requests = JSON.parse(init.body as string) as { id: number; params: number }[]
      const params = new Map(requests.map((request) => [request.id, request.params]))
      return Response.json(
        order(requests.map((request) => request.id)).map((id) => {
          const value = params.get(id)!
          return value < 0
            ? { id, error: { code: 7, message: 'negative' } }
            : { id, result: value * 2 }
        }),
      )
    }) as unknown as typeof fetch
  }

  test('reports each result separately', async () => {
    const client = createBrpClient('http://brp', respondWith((ids) => ids))

    const [first, second] = await client.batch<number>('a', [1, -1])

    expect(first).toEqual({ ok: true, value: 2 })
    expect(second).toMatchObject({ ok: false, error: { code: 7 } })
  })

  test('matches results to requests when responses are reordered', async () => {
    const client = createBrpClient('http://brp', respondWith((ids) => ids.toReversed()))

    expect(await client.batch<number>('a', [1, 2])).toEqual([
      { ok: true, value: 2 },
      { ok: true, value: 4 },
    ])
  })

  test('sends nothing for an empty list', async () => {
    const { fetchFn, requests } = fakeFetch(() => ({ result: null }))

    expect(await createBrpClient('http://brp', fetchFn).batch('a', [])).toEqual([])
    expect(requests).toHaveLength(0)
  })
})
