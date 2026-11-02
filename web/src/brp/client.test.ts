import { describe, expect, test } from 'bun:test'
import { BrpError, connect, createBrpClient } from './client'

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

describe('connect', () => {
  test('reports methods and resources', async () => {
    const { fetchFn } = fakeFetch(({ method }) =>
      method === 'rpc.discover'
        ? { result: { methods: [{ name: 'world.query' }] } }
        : { result: ['game::Clock'] },
    )

    const connection = await connect(createBrpClient('http://brp', fetchFn))

    expect(connection.methods.has('world.query')).toBe(true)
    expect(connection.resources).toEqual(['game::Clock'])
  })
})
