import { BrpError, type BrpClient } from '@/brp/client'
import { parseJson } from '@/brp/json'
import { queryInParts } from '@/brp/parts'
import { componentTypes, type Registry, type UnreadablePart, unreadableParts } from '@/schema/registry'

export const NAME_COMPONENT = 'bevy_ecs::name::Name'
export const TRANSFORM_COMPONENT = 'bevy_transform::components::transform::Transform'
export const CHILD_OF_COMPONENT = 'bevy_ecs::hierarchy::ChildOf'
export const CHILDREN_COMPONENT = 'bevy_ecs::hierarchy::Children'
/** Marks the entity that holds a resource. Bevy panics if one is despawned or loses this. */
export const IS_RESOURCE = 'bevy_ecs::resource::IsResource'

const RESOURCE_ENTITY_ERROR =
  "This entity holds one of the app's resources. Bevy crashes the app if it's despawned or loses IsResource, so Periscope doesn't send that. Change the resource on the Resources tab instead."
const ADD_RESOURCE_MARK_ERROR =
  "IsResource marks the entity that holds one of the app's resources, so Periscope doesn't add it. Add the resource on the Resources tab instead."
const PARENT_LOOP_ERROR =
  "That entity is this one or one of its descendants. Bevy doesn't check for this, and a loop in the hierarchy can hang or crash the app, so Periscope didn't change the parent."

/**
 * BRP reports a resource that is absent from the world in one of two ways, depending
 * on whether the world has ever seen it. Their error codes are shared with other
 * resource errors, so only the message tells them apart.
 */
const RESOURCE_NOT_PRESENT = /^Resource (not registered|`.*` not present)/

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
  /** When this connection was made, in ms since the epoch. A reconnection is a new one. */
  connectedAt: number
}

/**
 * Bevy's own entities: `resource` holds one of the app's resources, and `hidden` has no
 * component BRP can see, which in practice means a one-shot system or an observer.
 */
export type EngineKind = 'resource' | 'hidden'

export type EntitySummary = { id: EntityId; name?: string; engine?: EngineKind }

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
export type WriteTarget =
  | { entity: EntityId; component: string; immutable?: boolean }
  | { resource: string }

type Discovery = { methods: { name: string }[] }

/** Confirms a BRP server is reachable and loads what it supports. */
export async function connect(client: BrpClient, url: string): Promise<Connection> {
  const [discovery, registry] = await Promise.all([
    client.call<Discovery>('rpc.discover'),
    client.call<Registry>('registry.schema'),
  ])
  const methods = new Set(discovery.methods.map((method) => method.name))
  return { client, url, methods, registry, connectedAt: Date.now() }
}

/**
 * Lists every entity, marking Bevy's own. Resource holders come from the same query, and
 * one more finds entities with none of the registry's components, which BRP can't show
 * anything of. Apps without `IsResource` just get no marks.
 */
export async function listEntities(
  client: BrpClient,
  registry: Registry,
  /** Hears the entities read so far, on a large world read in parts. */
  onProgress?: (partial: EntitySummary[]) => void,
): Promise<EntitySummary[]> {
  const without = componentTypes(registry).map(({ typePath }) => typePath)
  // Usually back before the first part, so partial lists already mark Bevy's internal entities.
  let hiddenIds = new Set<string>()
  const hidden = client
    .call<QueryRow[]>('world.query', { data: {}, filter: { without } })
    .catch(() => [])
    .then((rows) => {
      hiddenIds = new Set(rows.map(({ entity }) => String(entity)))
    })
  const summarize = ({ entity, components, has }: QueryRow): EntitySummary => {
    const name = components[NAME_COMPONENT]
    const engine = has?.[IS_RESOURCE] ? 'resource' : hiddenIds.has(String(entity)) ? 'hidden' : undefined
    return {
      id: entity,
      ...(typeof name === 'string' && { name }),
      ...(engine && { engine }),
    }
  }
  let sofar: QueryRow[] = []
  const report = onProgress && spaced((part: QueryRow[]) => {
    sofar = sofar.concat(part)
    return () => onProgress(sofar.map(summarize))
  })
  const rows = await queryInParts(client, registry, { data: { option: [NAME_COMPONENT], has: [IS_RESOURCE] } }, report).catch(
    () => {
      sofar = []
      return queryInParts(client, registry, { data: { option: [NAME_COMPONENT] } }, report)
    },
  )
  await hidden
  return rows.map(summarize)
}

/**
 * Wraps a handler for parts as they arrive. Every part is taken in, but what the handler
 * returns, which reports to the view, runs at most every `REPORT_EVERY_MS`, since each report
 * re-renders a view that may hold 250,000 rows.
 */
export function spaced<T>(take: (part: T) => () => void, every = REPORT_EVERY_MS) {
  let last = -Infinity
  return (part: T) => {
    const report = take(part)
    const now = performance.now()
    if (now - last >= every) {
      last = now
      report()
    }
  }
}

/** The shortest time between reports of a large world arriving in parts. */
export const REPORT_EVERY_MS = 500

/**
 * Counts every entity, and those that are Bevy's own, which `listEntities` marks with
 * `engine`. It reads only IDs, so at 50,000 entities it takes a quarter of the time.
 */
export async function countEntities(client: BrpClient, registry: Registry) {
  const without = componentTypes(registry).map(({ typePath }) => typePath)
  const [rows, resources, hidden] = await Promise.all([
    client.call<QueryRow[]>('world.query', { data: {} }),
    client.call<QueryRow[]>('world.query', { data: {}, filter: { with: [IS_RESOURCE] } }).catch(() => []),
    client.call<QueryRow[]>('world.query', { data: {}, filter: { without } }).catch(() => []),
  ])
  const engine = new Set([...resources, ...hidden].map(({ entity }) => String(entity)))
  return { total: rows.length, engine: engine.size }
}

/** Lists only entities with a parent or children, which keeps large worlds cheap. */
export async function listHierarchy(
  client: BrpClient,
  registry: Registry,
  /** Hears the entities read so far, on a large world read in parts. */
  onProgress?: (partial: HierarchyRow[]) => void,
): Promise<HierarchyRow[]> {
  const data = { option: [NAME_COMPONENT, CHILD_OF_COMPONENT] }
  const rows = new Map<string, HierarchyRow>()
  const add = (part: QueryRow[]) => {
    for (const { entity, components } of part) {
      const name = components[NAME_COMPONENT]
      const parent = components[CHILD_OF_COMPONENT]
      rows.set(String(entity), {
        id: entity,
        ...(typeof name === 'string' && { name }),
        ...((typeof parent === 'number' || typeof parent === 'bigint') && { parent }),
      })
    }
  }
  const report = spaced((part: QueryRow[]) => {
    add(part)
    return () => onProgress?.([...rows.values()])
  })
  const read = (component: string) => queryInParts(client, registry, { data, filter: { with: [component] } }, report)
  const [children, parents] = await Promise.all([read(CHILD_OF_COMPONENT), read(CHILDREN_COMPONENT)])
  // Read again from the whole result, in case a small world came back in one piece.
  rows.clear()
  add(children)
  add(parents)
  return [...rows.values()]
}

export async function inspectEntity(client: BrpClient, entity: EntityId): Promise<EntityDetails> {
  const components = await client.call<string[]>('world.list_components', { entity })
  return client.call<EntityDetails>('world.get_components', { entity, components })
}

/** `world.list_resources` reports registered types, so this sorts out which exist. */
export async function loadResources(client: BrpClient) {
  const typePaths = await client.call<string[]>('world.list_resources')
  const results = await client.callAll<{ value: unknown }>(
    'world.get_resources',
    typePaths.map((resource) => ({ resource })),
  )

  const entries: ResourceEntry[] = []
  const absent: string[] = []
  results.forEach((result, i) => {
    const typePath = typePaths[i]
    if (result.ok) {
      entries.push({ typePath, value: result.value.value })
    } else if (RESOURCE_NOT_PRESENT.test(result.error.message)) {
      absent.push(typePath)
    } else {
      entries.push({ typePath, error: result.error.message })
    }
  })
  return { entries, absent }
}

/**
 * Which registered resources are in the world, without reading their values. Recent Bevy
 * keeps each resource on its own entity, so one query finds them all. Older apps don't
 * register `IsResource`, so for them this falls back to reading every resource.
 */
export async function findResources(client: BrpClient) {
  const typePaths = await client.call<string[]>('world.list_resources')
  let rows: QueryRow[]
  try {
    rows = await client.call<QueryRow[]>('world.query', {
      data: { has: typePaths },
      filter: { with: [IS_RESOURCE] },
    })
  } catch {
    const { entries, absent } = await loadResources(client)
    return { present: entries.map(({ typePath }) => typePath), absent }
  }
  const found = new Set(
    rows.flatMap(({ has = {} }) => Object.keys(has).filter((typePath) => has[typePath])),
  )
  return {
    present: typePaths.filter((typePath) => found.has(typePath)),
    absent: typePaths.filter((typePath) => !found.has(typePath)),
  }
}

export async function listResources(client: BrpClient): Promise<ResourceEntry[]> {
  return (await loadResources(client)).entries
}

export async function spawnEntity(client: BrpClient, name: string) {
  const { entity } = await client.call<{ entity: EntityId }>('world.spawn_entity', {
    components: { [NAME_COMPONENT]: name },
  })
  return entity
}

/** Appended to a duplicate's Name, so it can be told apart from the original. */
const COPY_SUFFIX = ' (copy)'

/**
 * Spawns an entity from components keyed by type path, as `world.spawn_entity` takes them.
 * Children are left out, since inserting them would take them from their parent, and so is
 * the mark of a resource's entity. If the app refuses a component, the rest are added one at
 * a time, so one bad component doesn't stop them, and the refused ones are returned.
 * Any other failure, such as a timeout, is thrown.
 */
export async function spawnComponents(client: BrpClient, components: Record<string, unknown>) {
  const kept = Object.fromEntries(
    Object.entries(components).filter(([typePath]) => typePath !== CHILDREN_COMPONENT && typePath !== IS_RESOURCE),
  )
  try {
    const { entity } = await client.call<{ entity: EntityId }>('world.spawn_entity', { components: kept })
    return { entity, skipped: [] as string[] }
  } catch (error) {
    // Only a refusal means nothing spawned. After a timeout the app may still spawn it.
    if (!(error instanceof BrpError)) {
      throw error
    }
    const { entity } = await client.call<{ entity: EntityId }>('world.spawn_entity', { components: {} })
    const skipped: string[] = []
    for (const [typePath, value] of Object.entries(kept)) {
      await insertComponent(client, entity, typePath, value).catch(() => skipped.push(typePath))
    }
    return { entity, skipped }
  }
}

/** Spawns a copy of an entity with every component BRP can read, renamed with " (copy)". */
export async function duplicateEntity(client: BrpClient, entity: EntityId) {
  const { components } = await inspectEntity(client, entity)
  if (IS_RESOURCE in components) {
    throw new Error("This entity holds one of the app's resources, which can't be copied.")
  }
  const name = components[NAME_COMPONENT]
  return spawnComponents(
    client,
    typeof name === 'string' ? { ...components, [NAME_COMPONENT]: name + COPY_SUFFIX } : components,
  )
}

/**
 * Reads an entity written as JSON, the way copying one writes it: an object of components
 * keyed by type path. Throws with a readable message for anything else.
 */
export function parseEntityJson(text: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = parseJson(text)
  } catch {
    throw new Error('This is not valid JSON.')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('An entity is a JSON object of components, keyed by type path.')
  }
  if (Object.keys(parsed).length === 0) {
    throw new Error('This entity has no components.')
  }
  return parsed as Record<string, unknown>
}

/** Despawns an entity, unless it holds a resource. Checking first costs one small request. */
export async function despawnEntity(client: BrpClient, entity: EntityId) {
  const components = await client.call<string[]>('world.list_components', { entity })
  if (components.includes(IS_RESOURCE)) {
    throw new Error(RESOURCE_ENTITY_ERROR)
  }
  return client.call('world.despawn_entity', { entity })
}

/**
 * Inserts a component, unless it's IsResource. Its insert hook makes the entity the holder of
 * whichever resource the value names, and Periscope then can't despawn it. A ChildOf that
 * would make the entity its own ancestor is refused too, as `setParent` refuses it.
 */
export async function insertComponent(
  client: BrpClient,
  entity: EntityId,
  component: string,
  value: unknown,
) {
  if (component === IS_RESOURCE) {
    throw new Error(ADD_RESOURCE_MARK_ERROR)
  }
  if (component === CHILD_OF_COMPONENT && isEntityId(value) && (await wouldLoop(client, entity, value))) {
    throw new Error(PARENT_LOOP_ERROR)
  }
  return client.call('world.insert_components', { entity, components: { [component]: value } })
}

function isEntityId(value: unknown): value is EntityId {
  return typeof value === 'number' || typeof value === 'bigint'
}

/** An entity's Name, or undefined if it has none. */
export async function entityName(client: BrpClient, entity: EntityId) {
  const { components } = await client.call<EntityDetails>('world.get_components', {
    entity,
    components: [NAME_COMPONENT],
  })
  const name = components[NAME_COMPONENT]
  return typeof name === 'string' ? name : undefined
}

/** An entity's parent, from its ChildOf, or undefined if it has none. */
export async function parentOf(client: BrpClient, entity: EntityId) {
  const { components } = await client.call<EntityDetails>('world.get_components', {
    entity,
    components: [CHILD_OF_COMPONENT],
  })
  const parent = components[CHILD_OF_COMPONENT]
  return isEntityId(parent) ? parent : undefined
}

/**
 * Whether making `parent` the parent of `entity` would put the entity above itself: when
 * `parent` is the entity or one of its descendants. Bevy doesn't check for this. It walks up
 * from `parent`, one request per level, which hierarchies are rarely deep enough to notice.
 */
export async function wouldLoop(client: BrpClient, entity: EntityId, parent: EntityId) {
  const seen = new Set<string>()
  let current: EntityId | undefined = parent
  while (current !== undefined) {
    if (String(current) === String(entity)) return true
    // A loop that's already there, above the entity, which this change wouldn't add to.
    if (seen.has(String(current))) return false
    seen.add(String(current))
    current = await parentOf(client, current)
  }
  return false
}

/**
 * Gives an entity a new parent, or none. BRP's `world.reparent_entities` keeps the old and
 * new parents' Children in step. A parent that would make a loop is refused.
 */
export async function setParent(client: BrpClient, entity: EntityId, parent: EntityId | undefined) {
  if (parent !== undefined && (await wouldLoop(client, entity, parent))) {
    throw new Error(PARENT_LOOP_ERROR)
  }
  return client.call('world.reparent_entities', { entities: [entity], ...(parent !== undefined && { parent }) })
}

export async function removeComponent(client: BrpClient, entity: EntityId, component: string) {
  if (component === IS_RESOURCE) {
    throw new Error(RESOURCE_ENTITY_ERROR)
  }
  return client.call('world.remove_components', { entity, components: [component] })
}

export async function readResource(client: BrpClient, resource: string) {
  return (await client.call<{ value: unknown }>('world.get_resources', { resource })).value
}

export function insertResource(client: BrpClient, resource: string, value: unknown) {
  return client.call('world.insert_resources', { resource, value })
}

export function removeResource(client: BrpClient, resource: string) {
  return client.call('world.remove_resources', { resource })
}

/**
 * Writes a value at a reflection path, using Rust field names. An empty path
 * replaces the whole value, which uses serde names and resets serde-skipped fields.
 */
export function writeValue(client: BrpClient, target: WriteTarget, path: string, value: unknown) {
  if ('resource' in target) {
    return client.call('world.mutate_resources', { ...target, path, value })
  }
  const { entity, component, immutable } = target
  // Mutating an immutable component panics in Bevy and takes the whole app down,
  // so these are only ever replaced.
  return immutable
    ? insertComponent(client, entity, component, value)
    : client.call('world.mutate_components', { entity, component, path, value })
}

/** Swaps a component or resource for a new value, instead of merging into the old one. */
export function replaceValue(client: BrpClient, target: WriteTarget, value: unknown) {
  return 'resource' in target
    ? insertResource(client, target.resource, value)
    : insertComponent(client, target.entity, target.component, value)
}

/** Explains why BRP refused to add a resource, when the cause is known. */
export function describeAddError(message: string) {
  return message.includes('Resource is not registered')
    ? "This app has never used this resource, so BRP can't add it. Only resources the running world already knows about can be added."
    : message
}

/** Shown for a value without serde support, whether BRP said so or the registry did. */
export const NO_SERDE = "Can't be read: this type has no serde support."

/** BRP names the innermost type it couldn't serialize, like ``type `a::B` did not register``. */
const UNSERIALIZED_TYPE = /type `([^`]+)` did not register/

/**
 * Why a value can't be read. Without serde support anywhere inside it, BRP refuses the
 * whole value, so this names the fields at fault, from the registry or else BRP's message.
 */
export type ReadFailure =
  | { kind: 'self' }
  | { kind: 'fields'; parts: UnreadablePart[] }
  | { kind: 'contains'; typePath: string }
  | { kind: 'other'; message: string }

export function readFailure(registry: Registry, typePath: string, message?: string): ReadFailure {
  if (message !== undefined && !NOT_SERIALIZABLE.test(message)) {
    return { kind: 'other', message }
  }
  const parts = unreadableParts(registry, typePath)
  if (parts.length > 0) {
    return parts[0].field === '' ? { kind: 'self' } : { kind: 'fields', parts }
  }
  const inner = message?.match(UNSERIALIZED_TYPE)?.[1]
  return inner && inner !== typePath ? { kind: 'contains', typePath: inner } : { kind: 'self' }
}

// Room for an "Entity" column heading, even when every ID is short.
const MIN_ID_CHARS = 6

/** The length of the longest ID, so an ID column fits every row on every page. */
export function longestIdChars(ids: Iterable<EntityId>) {
  let longest = MIN_ID_CHARS
  // A loop, since spreading 100k lengths into Math.max can overflow the stack.
  for (const id of ids) {
    longest = Math.max(longest, entityLabel(id).length)
  }
  return longest
}

// Room for "Unnamed" and the sort arrow, or about what the column had before it fit its names.
const MIN_NAME_CHARS = 28
// Longer names are clipped, with the whole name on hover, so one can't take the whole table.
const MAX_NAME_CHARS = 40

/** The length of the longest name, within limits, so a Name column fits every row on every page. */
export function longestNameChars(names: Iterable<string | undefined>) {
  let longest = MIN_NAME_CHARS
  for (const name of names) {
    if (name !== undefined && name.length > longest) {
      longest = name.length
      if (longest >= MAX_NAME_CHARS) {
        return MAX_NAME_CHARS
      }
    }
  }
  return longest
}

/** Formats an entity the way Bevy prints it, such as `37v0`. */
export function entityLabel(id: EntityId) {
  const bits = BigInt(id)
  const index = INDEX_MASK - (bits & INDEX_MASK)
  return `${index}v${bits >> INDEX_BITS}`
}

const ENTITY_LABEL = /^(\d+)v(\d+)$/

/** Reads an entity written like `37v0`, as `entityLabel` writes it. */
export function parseEntityLabel(text: string): EntityId | undefined {
  const match = ENTITY_LABEL.exec(text)
  if (!match) {
    return undefined
  }
  const [index, generation] = [BigInt(match[1]), BigInt(match[2])]
  if (index > INDEX_MASK || generation > INDEX_MASK) {
    return undefined
  }
  const bits = (generation << INDEX_BITS) | (INDEX_MASK - index)
  // A number when it fits, like the IDs BRP sends, so the two compare equal.
  return bits <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bits) : bits
}
