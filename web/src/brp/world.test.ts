import { describe, expect, test } from 'bun:test'
import { BrpError, type BrpClient, type CallResult } from './client'
import {
  countEntities,
  connect,
  despawnEntity,
  describeAddError,
  readFailure,
  duplicateEntity,
  entityLabel,
  findResources,
  insertComponent,
  inspectEntity,
  removeComponent,
  listEntities,
  listHierarchy,
  listResources,
  loadResources,
  longestNameChars,
  parseEntityJson,
  parseEntityLabel,
  setParent,
  spawnComponents,
  wouldLoop,
  writeValue,
} from './world'
import type { Registry } from '@/schema/registry'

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
      // An error stands for a call that BRP rejects.
      if (call[method] instanceof Error) {
        throw call[method]
      }
      return call[method] as T
    },
    callAll: async <T,>() => callAll as CallResult<T>[],
    watch: async () => {},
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
  const NAME = 'bevy_ecs::name::Name'
  const IS_RESOURCE = 'bevy_ecs::resource::IsResource'
  const registry = {
    'game::Health': { typePath: 'game::Health', shortPath: 'Health', kind: 'Struct', reflectTypes: ['Component'] },
  }

  /** Answers the main query and the query for entities without any component in turn. */
  function client(main: unknown, hidden: unknown) {
    const fake = fakeClient({})
    fake.call = async <T,>(_method: string, params?: unknown) => {
      fake.params.push(params)
      const result = (params as { filter?: unknown }).filter ? hidden : main
      if (result instanceof Error) {
        throw result
      }
      return result as T
    }
    return fake
  }

  test("marks Bevy's own entities, and keeps the app's whether named or not", async () => {
    const fake = client(
      [
        { entity: 1, components: { [NAME]: 'Unit 0' }, has: { [IS_RESOURCE]: false } },
        { entity: 2, components: {}, has: { [IS_RESOURCE]: false } },
        { entity: 3, components: {}, has: { [IS_RESOURCE]: true } },
        { entity: 4, components: {}, has: { [IS_RESOURCE]: false } },
      ],
      [{ entity: 4, components: {} }],
    )

    expect(await listEntities(fake, registry)).toEqual([
      { id: 1, name: 'Unit 0' },
      { id: 2 },
      { id: 3, engine: 'resource' },
      { id: 4, engine: 'hidden' },
    ])
    expect(fake.params).toContainEqual({ data: {}, filter: { without: ['game::Health'] } })
  })

  test('still lists entities when the app has no IsResource', async () => {
    const fake = fakeClient({})
    let calls = 0
    fake.call = async <T,>(_method: string, params?: unknown) => {
      calls++
      if ((params as { data: { has?: unknown } }).data.has) {
        throw new BrpError(-23402, 'Unknown component type: `bevy_ecs::resource::IsResource`')
      }
      return ((params as { filter?: unknown }).filter ? [] : [{ entity: 1, components: {} }]) as T
    }

    expect(await listEntities(fake, registry)).toEqual([{ id: 1 }])
    // The hidden-entity query, one ID read that both tries share, and each try.
    expect(calls).toBe(4)
  })
})

describe('countEntities', () => {
  const IS_RESOURCE = 'bevy_ecs::resource::IsResource'
  const registry = {
    'game::Health': { typePath: 'game::Health', shortPath: 'Health', kind: 'Struct', reflectTypes: ['Component'] },
  }
  const rows = (...ids: number[]) => ids.map((entity) => ({ entity, components: {} }))

  /** Entities 1 to 5, where 3 holds a resource and 3 and 4 have no registered component. */
  function client(resources: unknown = rows(3)) {
    const fake = fakeClient({})
    fake.call = async <T,>(_method: string, params?: unknown) => {
      const filter = (params as { filter?: { with?: string[]; without?: string[] } }).filter
      const result = filter?.with?.includes(IS_RESOURCE) ? resources : filter?.without ? rows(3, 4) : rows(1, 2, 3, 4, 5)
      if (result instanceof Error) throw result
      return result as T
    }
    return fake
  }

  test("counts Bevy's entities once, even when they're both resources and hidden", async () => {
    expect(await countEntities(client(), registry)).toEqual({ total: 5, engine: 2 })
  })

  test('still counts when the app has no IsResource', async () => {
    const missing = new BrpError(-23402, 'Unknown component type: `bevy_ecs::resource::IsResource`')
    expect(await countEntities(client(missing), registry)).toEqual({ total: 5, engine: 2 })
  })
})

describe('listHierarchy', () => {
  test('merges parents and children without repeating an entity', async () => {
    const CHILD_OF = 'bevy_ecs::hierarchy::ChildOf'
    const NAME = 'bevy_ecs::name::Name'
    const middle = { entity: 2, components: { [NAME]: 'Mid', [CHILD_OF]: 1 } }
    const results = [
      [middle, { entity: 3, components: { [CHILD_OF]: 2 } }],
      [{ entity: 1, components: { [NAME]: 'Top' } }, middle],
    ]
    const client = fakeClient({})
    // The first query of each reads only IDs, to see whether to read it in parts.
    client.call = async <T,>(_method: string, params?: unknown) =>
      ((params as { data: { option?: unknown } }).data.option ? results.shift() : []) as T

    expect(await listHierarchy(client, {})).toEqual([
      { id: 2, name: 'Mid', parent: 1 },
      { id: 3, parent: 2 },
      { id: 1, name: 'Top' },
    ])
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
        { ok: false, error: new BrpError(-23501, 'Resource not registered: `game::Absent`') },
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

  test('keeps an unserializable resource that shares the absent error code', async () => {
    const message = 'type `game::Opaque` did not register the `ReflectSerialize` type data'
    const client = fakeClient({
      call: { 'world.list_resources': ['game::Opaque'] },
      callAll: [{ ok: false, error: new BrpError(-23501, message) }],
    })

    expect(await listResources(client)).toEqual([{ typePath: 'game::Opaque', error: message }])
  })
})

describe('loadResources', () => {
  test('separates absent resources, so they can be added', async () => {
    const client = fakeClient({
      call: { 'world.list_resources': ['game::Present', 'game::Absent'] },
      callAll: [
        { ok: true, value: { value: 3 } },
        { ok: false, error: new BrpError(-23501, 'Resource not registered: `game::Absent`') },
      ],
    })

    expect(await loadResources(client)).toEqual({
      entries: [{ typePath: 'game::Present', value: 3 }],
      absent: ['game::Absent'],
    })
  })
})

describe('resource entities', () => {
  test("won't despawn an entity that holds a resource, since Bevy would crash", async () => {
    const client = fakeClient({
      call: { 'world.list_components': ['game::Clock', 'bevy_ecs::resource::IsResource'] },
    })

    await expect(despawnEntity(client, 4)).rejects.toThrow('holds one of the app')
    // Only the check went out, not the despawn.
    expect(client.params).toEqual([{ entity: 4 }])
  })

  test('despawns any other entity', async () => {
    const client = fakeClient({ call: { 'world.list_components': ['game::Health'] } })

    await despawnEntity(client, 9)

    expect(client.params).toEqual([{ entity: 9 }, { entity: 9 }])
  })

  test("won't remove IsResource", async () => {
    const client = fakeClient({})

    await expect(removeComponent(client, 4, 'bevy_ecs::resource::IsResource')).rejects.toThrow('holds one of the app')
    expect(client.params).toEqual([])
  })

  test("won't add IsResource, which would make the entity hold a resource", async () => {
    const client = fakeClient({})

    await expect(insertComponent(client, 4, 'bevy_ecs::resource::IsResource', 7)).rejects.toThrow("doesn't add it")
    expect(client.params).toEqual([])
  })
})

describe('findResources', () => {
  test('finds present resources with one query, without reading them', async () => {
    const client = fakeClient({
      call: {
        'world.list_resources': ['game::Absent', 'game::Clock', 'game::Opaque'],
        'world.query': [
          { entity: 1, components: {}, has: { 'game::Absent': false, 'game::Clock': true, 'game::Opaque': false } },
          { entity: 2, components: {}, has: { 'game::Absent': false, 'game::Clock': false, 'game::Opaque': true } },
          // A resource that isn't reflected, so it matches none of them.
          { entity: 3, components: {}, has: { 'game::Absent': false, 'game::Clock': false, 'game::Opaque': false } },
        ],
      },
    })

    expect(await findResources(client)).toEqual({
      present: ['game::Clock', 'game::Opaque'],
      absent: ['game::Absent'],
    })
    expect(client.params[1]).toEqual({
      data: { has: ['game::Absent', 'game::Clock', 'game::Opaque'] },
      filter: { with: ['bevy_ecs::resource::IsResource'] },
    })
  })

  test('reads every resource when the app keeps resources off entities', async () => {
    const client = fakeClient({
      call: {
        'world.list_resources': ['game::Present', 'game::Absent'],
        'world.query': new BrpError(-23402, 'Unknown component type: `bevy_ecs::resource::IsResource`'),
      },
      callAll: [
        { ok: true, value: { value: 3 } },
        { ok: false, error: new BrpError(-23501, 'Resource not registered: `game::Absent`') },
      ],
    })

    expect(await findResources(client)).toEqual({ present: ['game::Present'], absent: ['game::Absent'] })
  })
})

describe('resource detection', () => {
  test('treats a removed resource as absent', async () => {
    const message = 'Resource `game::Weather` not present in the world'
    const client = fakeClient({
      call: { 'world.list_resources': ['game::Weather'] },
      callAll: [{ ok: false, error: new BrpError(-23502, message) }],
    })

    expect(await loadResources(client)).toEqual({ entries: [], absent: ['game::Weather'] })
  })
})

describe('describeAddError', () => {
  test('explains a resource the world has never seen', () => {
    expect(describeAddError('Resource is not registered: `a::B`')).toContain('never used')
  })

  test('leaves other messages alone', () => {
    expect(describeAddError('invalid type')).toBe('invalid type')
  })
})

describe('writeValue', () => {
  function recordingClient() {
    const calls: unknown[][] = []
    const client = fakeClient({})
    const call = async <T,>(method: string, params?: unknown) => {
      calls.push([method, params])
      return undefined as T
    }
    return { client: { ...client, call }, calls }
  }

  test('writes a component field', async () => {
    const { client, calls } = recordingClient()

    await writeValue(client, { entity: 1, component: 'a::B' }, '.c', 2)

    expect(calls[0]).toEqual([
      'world.mutate_components',
      { entity: 1, component: 'a::B', path: '.c', value: 2 },
    ])
  })

  test('replaces an immutable component, because mutating one crashes the app', async () => {
    const { client, calls } = recordingClient()

    await writeValue(client, { entity: 1, component: 'a::B', immutable: true }, '', 2)

    expect(calls[0]).toEqual([
      'world.insert_components',
      { entity: 1, components: { 'a::B': 2 } },
    ])
  })

  test('writes a resource field', async () => {
    const { client, calls } = recordingClient()

    await writeValue(client, { resource: 'a::B' }, '', 2)

    expect(calls[0]).toEqual(['world.mutate_resources', { resource: 'a::B', path: '', value: 2 }])
  })
})

describe('readFailure', () => {
  const missing = (typePath: string) => `type \`${typePath}\` did not register the \`ReflectSerialize\` or \`Other\` type data`
  const registry: Registry = {
    'a::Handle': { typePath: 'a::Handle', shortPath: 'Handle', kind: 'Value' },
    'a::Telemetry': {
      typePath: 'a::Telemetry',
      shortPath: 'Telemetry',
      kind: 'Struct',
      properties: { handle: { type: { $ref: '#/$defs/a::Handle' } } },
    },
    'a::Mode': { typePath: 'a::Mode', shortPath: 'Mode', kind: 'Enum' },
  }

  test('blames the type itself when it is opaque', () => {
    expect(readFailure(registry, 'a::Handle', missing('a::Handle'))).toEqual({ kind: 'self' })
  })

  test('names the field at fault', () => {
    expect(readFailure(registry, 'a::Telemetry', missing('a::Handle'))).toEqual({
      kind: 'fields',
      parts: [{ field: 'handle', typePath: 'a::Handle' }],
    })
  })

  test("falls back to BRP's message when the registry can't tell", () => {
    expect(readFailure(registry, 'a::Mode', missing('a::Handle'))).toEqual({ kind: 'contains', typePath: 'a::Handle' })
  })

  test('leaves other messages alone', () => {
    expect(readFailure(registry, 'a::Telemetry', 'Component `a::B` not present')).toEqual({
      kind: 'other',
      message: 'Component `a::B` not present',
    })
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

describe('parseEntityLabel', () => {
  test('reads back what entityLabel writes', () => {
    for (const id of [4294967258, 4294967295, 2 * 2 ** 32 + 4294967258, (1n << 53n) + 4294967258n]) {
      expect(parseEntityLabel(entityLabel(id))).toBe(id)
    }
  })

  test('refuses anything else', () => {
    expect(parseEntityLabel('37')).toBeUndefined()
    expect(parseEntityLabel('v0')).toBeUndefined()
    expect(parseEntityLabel('37v0x')).toBeUndefined()
    expect(parseEntityLabel(`${2 ** 32}v0`)).toBeUndefined()
  })
})

describe('duplicateEntity', () => {
  const components = {
    'bevy_ecs::name::Name': 'Player',
    'game::Health': { current: 10 },
    'bevy_ecs::hierarchy::Children': [1, 2],
  }

  test('spawns a renamed copy without the children', async () => {
    const client = fakeClient({
      call: {
        'world.list_components': Object.keys(components),
        'world.get_components': { components, errors: {} },
        'world.spawn_entity': { entity: 77 },
      },
    })

    expect(await duplicateEntity(client, 5)).toEqual({ entity: 77, skipped: [] })
    expect(client.params.at(-1)).toEqual({
      components: { 'bevy_ecs::name::Name': 'Player (copy)', 'game::Health': { current: 10 } },
    })
  })

  test('adds components one at a time when the app refuses one', async () => {
    const calls: [string, unknown][] = []
    const client: BrpClient = {
      call: async <T,>(method: string, params?: unknown) => {
        calls.push([method, params])
        const sent = (params as { components?: Record<string, unknown> })?.components ?? {}
        if (method === 'world.list_components') return Object.keys(components) as T
        if (method === 'world.get_components') return { components, errors: {} } as T
        if (method === 'world.spawn_entity') {
          if ('game::Health' in sent) throw new BrpError(-1, 'Unknown component type')
          return { entity: 77 } as T
        }
        if (method === 'world.insert_components' && 'game::Health' in sent) {
          throw new BrpError(-1, 'Unknown component type')
        }
        return null as T
      },
      callAll: async () => [],
      watch: async () => {},
    }

    expect(await duplicateEntity(client, 5)).toEqual({ entity: 77, skipped: ['game::Health'] })
    expect(calls.filter(([method]) => method === 'world.insert_components')).toHaveLength(2)
  })

  test("won't copy an entity that holds a resource", async () => {
    const client = fakeClient({
      call: {
        'world.list_components': ['bevy_ecs::resource::IsResource'],
        'world.get_components': { components: { 'bevy_ecs::resource::IsResource': [] }, errors: {} },
      },
    })

    await expect(duplicateEntity(client, 5)).rejects.toThrow('resources')
  })
})

describe('spawnComponents', () => {
  test("leaves out children and a resource's mark", async () => {
    const client = fakeClient({ call: { 'world.spawn_entity': { entity: 8 } } })

    await spawnComponents(client, {
      'game::Health': { current: 1 },
      'bevy_ecs::hierarchy::Children': [1],
      'bevy_ecs::resource::IsResource': [],
    })

    expect(client.params).toEqual([{ components: { 'game::Health': { current: 1 } } }])
  })

  test('adds components one at a time when the app refuses one', async () => {
    const params: unknown[] = []
    const client = fakeClient({})
    client.call = (async (method: string, methodParams?: { components?: object }) => {
      params.push(method)
      if (method === 'world.spawn_entity' && Object.keys(methodParams?.components ?? {}).length > 0) {
        throw new BrpError(-23402, 'Unknown component type')
      }
      return { entity: 9 }
    }) as BrpClient['call']

    expect(await spawnComponents(client, { 'game::Health': { current: 1 } })).toEqual({ entity: 9, skipped: [] })
    expect(params).toEqual(['world.spawn_entity', 'world.spawn_entity', 'world.insert_components'])
  })

  test("doesn't spawn again after a timeout, as the app may still carry out the first", async () => {
    const client = fakeClient({ call: { 'world.spawn_entity': new DOMException('The operation timed out.', 'TimeoutError') } })

    await expect(spawnComponents(client, { 'game::Health': { current: 1 } })).rejects.toThrow('timed out')
    expect(client.params).toHaveLength(1)
  })
})

describe('parseEntityJson', () => {
  test('reads components keyed by type path, keeping large entity IDs', () => {
    expect(parseEntityJson('{"game::Owner": 18446744069414584321}')).toEqual({
      'game::Owner': 18446744069414584321n,
    })
  })

  test('explains what it needs', () => {
    expect(() => parseEntityJson('{')).toThrow('not valid JSON')
    expect(() => parseEntityJson('[1]')).toThrow('JSON object of components')
    expect(() => parseEntityJson('"Player"')).toThrow('JSON object of components')
    expect(() => parseEntityJson('{}')).toThrow('no components')
  })
})

describe('longestNameChars', () => {
  test('fits the longest name, within limits', () => {
    expect(longestNameChars([undefined, 'Unit 1'])).toBe(28)
    expect(longestNameChars(['Unit 1', 'Player Camera Rig Controller Main'])).toBe(33)
    expect(longestNameChars(['x'.repeat(100)])).toBe(40)
  })
})

describe('parents', () => {
  const CHILD_OF = 'bevy_ecs::hierarchy::ChildOf'

  /** A fake app where each entity's parent is in `parents`, recording every call. */
  function hierarchy(parents: Record<number, number>) {
    const calls: [string, unknown][] = []
    const client = fakeClient({})
    client.call = async <T,>(method: string, params?: unknown) => {
      calls.push([method, params])
      if (method === 'world.get_components') {
        const parent = parents[(params as { entity: number }).entity]
        return { components: parent === undefined ? {} : { [CHILD_OF]: parent }, errors: {} } as T
      }
      return null as T
    }
    const writes = () => calls.filter(([method]) => method !== 'world.get_components')
    return { client, writes }
  }

  // 1 is the root, 2 its child, and 3 its grandchild. 4 stands alone.
  const tree = { 2: 1, 3: 2 }

  test('moves an entity under a parent outside its own branch', async () => {
    const { client, writes } = hierarchy(tree)
    await setParent(client, 3, 4)
    expect(writes()).toEqual([['world.reparent_entities', { entities: [3], parent: 4 }]])
  })

  test('removes the parent when given none', async () => {
    const { client, writes } = hierarchy(tree)
    await setParent(client, 3, undefined)
    expect(writes()).toEqual([['world.reparent_entities', { entities: [3] }]])
  })

  test("refuses one of the entity's descendants, or the entity itself, and sends nothing", async () => {
    const { client, writes } = hierarchy(tree)
    await expect(setParent(client, 1, 3)).rejects.toThrow(/descendants/)
    await expect(setParent(client, 1, 1)).rejects.toThrow(/descendants/)
    expect(writes()).toEqual([])
  })

  test('refuses the same loop when ChildOf is added or edited directly', async () => {
    const { client, writes } = hierarchy(tree)
    await expect(insertComponent(client, 1, CHILD_OF, 3)).rejects.toThrow(/descendants/)
    await insertComponent(client, 3, CHILD_OF, 4)
    expect(writes()).toEqual([['world.insert_components', { entity: 3, components: { [CHILD_OF]: 4 } }]])
  })

  test('stops at a loop already above the parent, which the change does not join', async () => {
    const { client } = hierarchy({ 5: 6, 6: 5 })
    expect(await wouldLoop(client, 1, 5)).toBe(false)
  })
})
