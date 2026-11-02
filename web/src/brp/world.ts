import type { BrpClient } from '@/brp/client'
import type { Registry } from '@/schema/registry'

export const NAME_COMPONENT = 'bevy_ecs::name::Name'
const CHILD_OF_COMPONENT = 'bevy_ecs::hierarchy::ChildOf'
const CHILDREN_COMPONENT = 'bevy_ecs::hierarchy::Children'

/**
 * BRP reports a registered resource that is absent from the world like this. Its
 * error code is shared with other resource errors, so only the message tells them apart.
 */
const RESOURCE_NOT_PRESENT = /^Resource not registered/

/** BRP's message for a type that reflection can see but serde can't handle. */
const NOT_SERIALIZABLE = /did not register the `Reflect(Serialize|Deserialize)/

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

export type HierarchyRow = EntitySummary & { parent?: EntityId }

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

/** A component on an entity, or a resource. */
export type WriteTarget = { entity: EntityId; component: string } | { resource: string }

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

/** Lists only entities with a parent or children, which keeps large worlds cheap. */
export async function listHierarchy(client: BrpClient): Promise<HierarchyRow[]> {
  const data = { option: [NAME_COMPONENT, CHILD_OF_COMPONENT] }
  const [children, parents] = await Promise.all(
    [CHILD_OF_COMPONENT, CHILDREN_COMPONENT].map((component) =>
      client.call<QueryRow[]>('world.query', { data, filter: { with: [component] } }),
    ),
  )

  const rows = new Map<string, HierarchyRow>()
  for (const { entity, components } of [...children, ...parents]) {
    const name = components[NAME_COMPONENT]
    const parent = components[CHILD_OF_COMPONENT]
    rows.set(String(entity), {
      id: entity,
      ...(typeof name === 'string' && { name }),
      ...((typeof parent === 'number' || typeof parent === 'bigint') && { parent }),
    })
  }
  return [...rows.values()]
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
    return RESOURCE_NOT_PRESENT.test(result.error.message)
      ? []
      : [{ typePath, error: result.error.message }]
  })
}

/**
 * Writes a value at a reflection path, using Rust field names. An empty path
 * replaces the whole value, which uses serde names and resets serde-skipped fields.
 */
export function writeValue(client: BrpClient, target: WriteTarget, path: string, value: unknown) {
  const method = 'resource' in target ? 'world.mutate_resources' : 'world.mutate_components'
  return client.call(method, { ...target, path, value })
}

/** Turns BRP's message for a value it couldn't read into something readable. */
export function describeReadError(message: string) {
  return NOT_SERIALIZABLE.test(message) ? "Can't be read: this type has no serde support." : message
}

/** Formats an entity the way Bevy prints it, such as `37v0`. */
export function entityLabel(id: EntityId) {
  const bits = BigInt(id)
  const index = INDEX_MASK - (bits & INDEX_MASK)
  return `${index}v${bits >> INDEX_BITS}`
}
