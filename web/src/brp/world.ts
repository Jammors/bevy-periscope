import type { BrpClient } from '@/brp/client'
import type { Registry } from '@/schema/registry'

export const NAME_COMPONENT = 'bevy_ecs::name::Name'

/** BRP's error for a resource type that is registered but absent from the world. */
const RESOURCE_NOT_PRESENT = -23501

const INDEX_BITS = 32n
const INDEX_MASK = (1n << INDEX_BITS) - 1n

/** Entity IDs are u64s, so very high generations arrive as bigints. */
export type EntityId = number | bigint

export type Connection = {
  client: BrpClient
  url: string
  methods: Set<string>
  registry: Registry
}

export type EntitySummary = { id: EntityId; name?: string }

export type EntityDetails = {
  components: Record<string, unknown>
  errors: Record<string, { message: string }>
}

export type ResourceEntry = { typePath: string } & (
  | { value: unknown; error?: undefined }
  | { error: string }
)

export type QueryRow = {
  entity: EntityId
  components: Record<string, unknown>
  has?: Record<string, boolean>
}

type Discovery = { methods: { name: string }[] }

/** Confirms a BRP server is reachable and loads what it supports. */
export async function connect(client: BrpClient, url: string): Promise<Connection> {
  const [discovery, registry] = await Promise.all([
    client.call<Discovery>('rpc.discover'),
    client.call<Registry>('registry.schema'),
  ])
  const methods = new Set(discovery.methods.map((method) => method.name))
  return { client, url, methods, registry }
}

export async function listEntities(client: BrpClient): Promise<EntitySummary[]> {
  const rows = await client.call<QueryRow[]>('world.query', {
    data: { option: [NAME_COMPONENT] },
  })
  return rows.map(({ entity, components }) => {
    const name = components[NAME_COMPONENT]
    return typeof name === 'string' ? { id: entity, name } : { id: entity }
  })
}

export async function inspectEntity(client: BrpClient, entity: EntityId): Promise<EntityDetails> {
  const components = await client.call<string[]>('world.list_components', { entity })
  return client.call<EntityDetails>('world.get_components', { entity, components })
}

/** `world.list_resources` reports registered types, so this keeps only those in the world. */
export async function listResources(client: BrpClient): Promise<ResourceEntry[]> {
  const typePaths = await client.call<string[]>('world.list_resources')
  const results = await client.callAll<{ value: unknown }>(
    'world.get_resources',
    typePaths.map((resource) => ({ resource })),
  )

  return results.flatMap((result, i): ResourceEntry[] => {
    const typePath = typePaths[i]
    if (result.ok) {
      return [{ typePath, value: result.value.value }]
    }
    return result.error.code === RESOURCE_NOT_PRESENT
      ? []
      : [{ typePath, error: result.error.message }]
  })
}

/** Formats an entity the way Bevy prints it, such as `37v0`. */
export function entityLabel(id: EntityId) {
  const bits = BigInt(id)
  const index = INDEX_MASK - (bits & INDEX_MASK)
  return `${index}v${bits >> INDEX_BITS}`
}
