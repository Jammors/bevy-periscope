import { describe, expect, test } from 'bun:test'
import { BrpError, type BrpClient, type CallResult } from './client'
import { connect, entityLabel, inspectEntity, listEntities, listResources } from './world'

type Handlers = {
  call?: Record<string, unknown>
  callAll?: CallResult<unknown>[]
}

function fakeClient({ call = {}, callAll = [] }: Handlers): BrpClient & { params: unknown[] } {
  const params: unknown[] = []
  return {
    params,
    call: async <T,>(method: string, methodParams?: unknown) => {
      params.push(methodParams)
      return call[method] as T
    },
    callAll: async <T,>() => callAll as CallResult<T>[],
  }
}

describe('connect', () => {
  test('loads methods and the type registry', async () => {
    const client = fakeClient({
      call: {
        'rpc.discover': { methods: [{ name: 'world.query' }] },
        'registry.schema': { 'game::Clock': { shortPath: 'Clock' } },
      },
    })

    const connection = await connect(client, 'http://brp')

    expect(connection.methods.has('world.query')).toBe(true)
    expect(connection.registry['game::Clock']?.shortPath).toBe('Clock')
    expect(connection.url).toBe('http://brp')
  })
})

describe('listEntities', () => {
  test('includes entities with and without a name', async () => {
    const client = fakeClient({
      call: {
        'world.query': [
          { entity: 1, components: { 'bevy_ecs::name::Name': 'Unit 0' } },
          { entity: 2, components: {} },
        ],
      },
    })

    expect(await listEntities(client)).toEqual([{ id: 1, name: 'Unit 0' }, { id: 2 }])
  })
})

describe('inspectEntity', () => {
  test('requests every component on the entity', async () => {
    const details = { components: { 'game::Health': 1 }, errors: {} }
    const client = fakeClient({
      call: { 'world.list_components': ['game::Health'], 'world.get_components': details },
    })

    expect(await inspectEntity(client, 9)).toEqual(details)
    expect(client.params[1]).toEqual({ entity: 9, components: ['game::Health'] })
  })
})

describe('listResources', () => {
  test('skips registered resources that are absent from the world', async () => {
    const client = fakeClient({
      call: { 'world.list_resources': ['game::Present', 'game::Absent'] },
      callAll: [
        { ok: true, value: { value: 3 } },
        { ok: false, error: new BrpError(-23501, 'Resource not registered') },
      ],
    })

    expect(await listResources(client)).toEqual([{ typePath: 'game::Present', value: 3 }])
  })

  test('keeps a resource that failed for another reason', async () => {
    const client = fakeClient({
      call: { 'world.list_resources': ['game::Broken'] },
      callAll: [{ ok: false, error: new BrpError(-23502, 'Cannot serialize') }],
    })

    expect(await listResources(client)).toEqual([
      { typePath: 'game::Broken', error: 'Cannot serialize' },
    ])
  })
})

describe('entityLabel', () => {
  test('decodes the index and generation', () => {
    expect(entityLabel(4294967258)).toBe('37v0')
    expect(entityLabel(4294967295)).toBe('0v0')
    expect(entityLabel(2 * 2 ** 32 + 4294967258)).toBe('37v2')
  })

  test('decodes a generation too large for a number', () => {
    expect(entityLabel((1n << 53n) + 4294967258n)).toBe('37v2097152')
  })
})
