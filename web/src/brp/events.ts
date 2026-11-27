import type { BrpClient } from '@/brp/client'
import { alwaysSerializes, isEngineCrate, type Registry, type SchemaType } from '@/schema/registry'

export const OBSERVE_EVENTS = 'world.observe+watch'
export const TRIGGER_EVENT = 'world.trigger_event'
export const WRITE_MESSAGE = 'world.write_message'

/**
 * Each watched type holds a connection open, and browsers allow about six per server,
 * which the inspector and the Watch panel need too.
 */
export const MAX_WATCHED = 3

/** BRP's answer when a type lacks `#[reflect(Event)]` or `#[reflect(Message)]`. */
const NOT_REFLECTABLE = /^(Event|Message) `[^`]+` is not reflectable/

function isEngineType(type: SchemaType) {
  return isEngineCrate(type.crateName ?? type.typePath.split('::')[0])
}

/** The app's own first, then Bevy's, each by short name. */
function byOwner(a: SchemaType, b: SchemaType) {
  return Number(isEngineType(a)) - Number(isEngineType(b)) || a.shortPath.localeCompare(b.shortPath)
}

export type EventType = SchemaType & {
  engine: boolean
  /** Whether Bevy can serialize every value, which it must for Periscope to watch it. */
  observable: boolean
}

/** Types registered with `#[reflect(Event)]`, which can be watched and triggered. */
export function eventTypes(registry: Registry): EventType[] {
  return Object.values(registry)
    .filter((type): type is SchemaType => type?.reflectTypes?.includes('Event') ?? false)
    .toSorted(byOwner)
    .map((type) => ({
      ...type,
      engine: isEngineType(type),
      observable: alwaysSerializes(registry, type.typePath),
    }))
}

/**
 * Types that might be messages. The schema doesn't say which types have
 * `#[reflect(Message)]`, so this offers every type that isn't something else,
 * and BRP refuses the rest when one is sent.
 */
export function messageCandidates(registry: Registry): SchemaType[] {
  const kinds = new Set(['Struct', 'TupleStruct', 'Enum'])
  const elsewhere = ['Component', 'Resource', 'Event']
  return Object.values(registry)
    .filter(
      (type): type is SchemaType =>
        type !== undefined &&
        kinds.has(type.kind) &&
        !elsewhere.some((reflected) => type.reflectTypes?.includes(reflected)),
    )
    .toSorted(byOwner)
}

/** Finds a type by its full path, or by a short name only one of them uses. */
export function resolveType(types: { typePath: string; shortPath: string }[], text: string) {
  const matches = types.filter((type) => type.typePath === text || type.shortPath === text)
  return matches.length === 1 ? matches[0].typePath : undefined
}

export function triggerEvent(client: BrpClient, event: string, value: unknown) {
  return client.call(TRIGGER_EVENT, { event, value })
}

export function writeMessage(client: BrpClient, message: string, value: unknown) {
  return client.call(WRITE_MESSAGE, { message, value })
}

/** Explains BRP's refusal of a type that isn't registered as an event or message. */
export function describeSendError(message: string) {
  const kind = message.match(NOT_REFLECTABLE)?.[1]
  if (kind === 'Message') {
    return "This type isn't registered as a message. Derive Message, add #[reflect(Message)], and call add_message for it."
  }
  if (kind === 'Event') {
    return "This type isn't registered as an event. Derive Event and add #[reflect(Event)]."
  }
  return message
}

/** The watch param keeps full type paths, which never contain a `|`. */
export function parseWatched(param: string | undefined) {
  return param ? param.split('|').filter(Boolean) : []
}

export function formatWatched(types: string[]) {
  return types.length > 0 ? types.join('|') : undefined
}

/**
 * The watched types it's safe to watch, even from an old or hand-written link: only ones
 * Bevy can serialize, since it panics on one it can't, and no more than `MAX_WATCHED`.
 */
export function safeToWatch(types: EventType[], watched: string[]) {
  return watched
    .filter((typePath) => types.some((type) => type.typePath === typePath && type.observable))
    .slice(0, MAX_WATCHED)
}
