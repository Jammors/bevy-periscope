import { describe, expect, test } from 'bun:test'
import { BrpError, createBrpClient } from './client'

type Request = { id: number; method: string; params?: unknown }

function fakeFetch(respond: (request: Request) => unknown) {
  const requests: Request[] = []
  const bodies: string[] = []
  const fetchFn = (async (_url: string, init: RequestInit) => {
    bodies.push(init.body as string)
    const request = JSON.parse(init.body as string) as Request
    requests.push(request)
    return Response.json({ jsonrpc: '2.0', id: request.id, ...(respond(request) as object) })
  }) as unknown as typeof fetch
  return { fetchFn, requests, bodies }
}

describe('call', () => {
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

  test('sends and receives large entity IDs exactly', async () => {
    const large = 18446744073709551615n
    const bodies: string[] = []
    const fetchFn = (async (_url: string, init: RequestInit) => {
      bodies.push(init.body as string)
      return new Response(`{"jsonrpc":"2.0","id":1,"result":{"entity":${large}}}`)
    }) as unknown as typeof fetch
    const client = createBrpClient('http://brp', fetchFn)

    const result = await client.call<{ entity: bigint }>('a', { entity: large })

    expect(result.entity).toBe(large)
    expect(bodies[0]).toContain(`"entity":${large}`)
  })
})

describe('callAll', () => {
  test('reports each result separately, in order', async () => {
    const { fetchFn, requests } = fakeFetch((request) => {
      const value = request.params as number
      return value < 0 ? { error: { code: 7, message: 'negative' } } : { result: value * 2 }
    })
    const client = createBrpClient('http://brp', fetchFn)

    const [first, second] = await client.callAll<number>('a', [1, -1])

    expect(first).toEqual({ ok: true, value: 2 })
    expect(second).toMatchObject({ ok: false, error: { code: 7 } })
    expect(requests).toHaveLength(2)
  })

  test('rejects when the server cannot be reached', async () => {
    const fetchFn = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch

    await expect(createBrpClient('http://brp', fetchFn).callAll('a', [1])).rejects.toThrow(TypeError)
  })

  test('hears each result as it arrives', async () => {
    const { fetchFn } = fakeFetch((request) => ({ result: request.params }))
    const heard: [unknown, number][] = []

    await createBrpClient('http://brp', fetchFn).callAll<number>('a', [5, 6], (result, index) =>
      heard.push([result.ok && result.value, index]),
    )

    expect(heard.toSorted((a, b) => a[1] - b[1])).toEqual([[5, 0], [6, 1]])
  })

  test('sends no more than inFlight at once, keeping results in order', async () => {
    let open = 0
    let most = 0
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const { id, params } = JSON.parse(String(init.body))
      open += 1
      most = Math.max(most, open)
      await new Promise((resolve) => setTimeout(resolve, 5 - params))
      open -= 1
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: params }))
    }) as unknown as typeof fetch

    const results = await createBrpClient('http://brp', fetchFn).callAll<number>('a', [1, 2, 3, 4, 5], undefined, 2)

    expect(results.map((result) => result.ok && result.value)).toEqual([1, 2, 3, 4, 5])
    expect(most).toBe(2)
  })

  test('sends the next request before handling the last reply', async () => {
    const steps: string[] = []
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const { id, params } = JSON.parse(String(init.body))
      steps.push(`send ${params}`)
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: params }))
    }) as unknown as typeof fetch

    await createBrpClient('http://brp', fetchFn).callAll<number>(
      'a',
      [1, 2],
      (result) => steps.push(`handle ${result.ok && result.value}`),
      1,
    )

    expect(steps).toEqual(['send 1', 'send 2', 'handle 1', 'handle 2'])
  })

  test('stops sending once the server cannot be reached', async () => {
    let sent = 0
    const fetchFn = (async () => {
      sent += 1
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch

    await expect(createBrpClient('http://brp', fetchFn).callAll('a', [1, 2, 3, 4], undefined, 1)).rejects.toThrow(
      TypeError,
    )
    expect(sent).toBe(1)
  })

  test('sends nothing for an empty list', async () => {
    const { fetchFn, requests } = fakeFetch(() => ({ result: null }))

    expect(await createBrpClient('http://brp', fetchFn).callAll('a', [])).toEqual([])
    expect(requests).toHaveLength(0)
  })
})
