import type { BrpClient } from '@/brp/client'
import { IS_RESOURCE } from '@/brp/world'
import { isEngineCrate, type Registry } from '@/schema/registry'

type RawAccess = {
  reads: number[]
  writes: number[]
  reads_inverted: boolean
  writes_inverted: boolean
}

type RawSystem = {
  name: string
  exclusive: boolean
  filtered_accesses: { access: RawAccess }[]
}

/** Two systems that may run at the same time and touch the same data, so Bevy can't run them in parallel. */
type RawConflict = {
  system_1: number
  system_2: number
  /** The components both touch, or `"World"` when one of them can touch anything. */
  conflicting_access: { Components?: number[] } | string
}

export type RawGraph = {
  components: { name: string; required: number[] }[]
  systems: RawSystem[]
  conflicts: RawConflict[]
}

export type FlowSystem = {
  name: string
  reads: string[]
  writes: string[]
  /** Exclusive systems can touch anything, so BRP has no type list for them. */
  broad: boolean
}

export type FlowType = {
  name: string
  resource: boolean
  /** For a message's queue, `Messages<T>`, the message type `T`. */
  message?: string
  readers: string[]
  writers: string[]
}

/** Two systems Bevy can't run in parallel, and the types they both touch, which may be none it can name. */
export type FlowConflict = { systems: [string, string]; types: string[] }

export type Flow = { systems: FlowSystem[]; types: FlowType[]; conflicts: FlowConflict[] }

/** Turns BRP's index-based graph into named reads and writes. */
export function buildFlow({ components, systems, conflicts }: RawGraph): Flow {
  const marker = components.findIndex(({ name }) => name === IS_RESOURCE)
  const types = new Map<string, FlowType>()

  function typeFor(index: number) {
    const component = components[index]
    if (!component || index === marker) {
      return undefined
    }
    let type = types.get(component.name)
    if (!type) {
      const resource = component.required.includes(marker)
      type = { name: component.name, resource, message: messageOf(component.name), readers: [], writers: [] }
      types.set(component.name, type)
    }
    return type
  }

  // A function added twice, such as `(tick, tick.run_if(c))`, has one name for both, so
  // later ones are numbered to keep them apart.
  const seen = new Map<string, number>()
  const flowSystems = systems.map(({ name: path, exclusive, filtered_accesses }) => {
    const count = (seen.get(path) ?? 0) + 1
    seen.set(path, count)
    const name = count === 1 ? path : `${path} (${count})`
    const writes = new Set<string>()
    const reads = new Set<string>()
    let broad = exclusive
    for (const { access } of filtered_accesses) {
      broad ||= access.reads_inverted || access.writes_inverted
      for (const index of access.writes) {
        const type = typeFor(index)
        if (type) writes.add(type.name)
      }
      for (const index of access.reads) {
        const type = typeFor(index)
        if (type) reads.add(type.name)
      }
    }
    for (const type of writes) {
      reads.delete(type)
      types.get(type)?.writers.push(name)
    }
    for (const type of reads) {
      types.get(type)?.readers.push(name)
    }
    return { name, reads: [...reads].sort(), writes: [...writes].sort(), broad }
  })

  const flowConflicts = conflicts.flatMap(({ system_1, system_2, conflicting_access }): FlowConflict[] => {
    const a = flowSystems[system_1]
    const b = flowSystems[system_2]
    if (!a || !b) {
      return []
    }
    const indices = typeof conflicting_access === 'object' ? (conflicting_access.Components ?? []) : []
    const names = indices.flatMap((index) => typeFor(index)?.name ?? [])
    return [{ systems: [a.name, b.name], types: names }]
  })

  return {
    systems: flowSystems.toSorted((a, b) => a.name.localeCompare(b.name)),
    types: [...types.values()].sort((a, b) => a.name.localeCompare(b.name)),
    conflicts: flowConflicts,
  }
}

/** Keeps systems outside Bevy's own crates, and the types they touch. */
export function withoutEngine({ systems, types, conflicts }: Flow): Flow {
  const kept = systems.filter(({ name }) => !isEngineCrate(name.split('::')[0]))
  const keptNames = new Set(kept.map(({ name }) => name))
  const names = new Set(kept.flatMap(({ reads, writes }) => [...reads, ...writes]))
  return {
    systems: kept,
    types: types.filter(({ name }) => names.has(name)),
    conflicts: conflicts.filter(({ systems: [a, b] }) => keptNames.has(a) && keptNames.has(b)),
  }
}

/** Whether any of a schedule's systems are the app's own, rather than all from Bevy's crates. */
export function hasOwnSystems(flow: Flow) {
  return flow.systems.some(({ name }) => !isEngineCrate(name.split('::')[0]))
}

/** The part of a system's path a person recognises, such as `advance_clock`. */
export function systemLabel(name: string) {
  // Generic arguments hold paths of their own, so only the name outside them is split.
  const outer = name.replace(/<.*>/s, '')
  return outer.split('::').filter((part) => !part.startsWith('{{')).at(-1) ?? name
}

/**
 * A message type's short name. Bevy's own messages aren't always in the registry, so without
 * one this drops the module paths, inside generic arguments too, like
 * `CheckParentHasComponent<GlobalTransform>`.
 */
export function messageLabel(registry: Registry, typePath: string) {
  return registry[typePath]?.shortPath ?? typePath.replace(/\b\w+::/g, '')
}

// A message's queue is a resource BRP names, though it doesn't reflect it, so this is the
// only way to find out which types are messages.
const MESSAGES = /^bevy_ecs::message::messages::Messages<(.+)>$/

/** The message type a `Messages<T>` queue holds, or undefined for any other type. */
export function messageOf(name: string) {
  return MESSAGES.exec(name)?.[1]
}

/**
 * A message type some system uses, with the systems that write it and read it, and the
 * resources its readers write, which may change when one is read.
 */
/**
 * A message type some system uses. `queue` is its type's name in a schedule's data flow, and
 * `schedules` the schedules that use it, for showing it on the Systems tab.
 */
export type UsedMessage = {
  typePath: string
  writers: string[]
  readers: string[]
  effects: string[]
  queue: string
  schedules: string[]
}

/**
 * The message types used across schedules. A `MessageWriter` writes the message's queue and a
 * `MessageReader` reads it, so each schedule's data flow says who sends and who receives.
 */
export function usedMessages(flows: Flow[], schedules: string[] = []): UsedMessage[] {
  type Found = {
    writers: Set<string>
    readers: Set<string>
    effects: Set<string>
    queue: string
    schedules: Set<string>
  }
  const found = new Map<string, Found>()
  for (const [index, flow] of flows.entries()) {
    // Resources only: a reader may touch thousands of entities' components, but few resources.
    const resources = new Set(
      flow.types.filter(({ resource, message }) => resource && !message).map(({ name }) => name),
    )
    for (const { name, message, writers, readers } of flow.types) {
      if (!message) continue
      const entry = found.get(message) ?? {
        writers: new Set(),
        readers: new Set(),
        effects: new Set(),
        queue: name,
        schedules: new Set(),
      }
      if (schedules[index] !== undefined) entry.schedules.add(schedules[index])
      writers.forEach((system) => entry.writers.add(systemLabel(system)))
      for (const system of readers) {
        entry.readers.add(systemLabel(system))
        const writes = flow.systems.find(({ name }) => name === system)?.writes ?? []
        writes.filter((type) => resources.has(type)).forEach((type) => entry.effects.add(type))
      }
      found.set(message, entry)
    }
  }
  return [...found]
    .map(([typePath, { writers, readers, effects, queue, schedules: used }]) => ({
      typePath,
      writers: [...writers].sort(),
      readers: [...readers].sort(),
      effects: [...effects].sort(),
      queue,
      schedules: [...used].sort(),
    }))
    .toSorted((a, b) => a.typePath.localeCompare(b.typePath))
}

/** Every message type some system in the app reads or writes, from every schedule. */
export async function loadUsedMessages(client: BrpClient) {
  const schedules = await listSchedules(client)
  return usedMessages(await Promise.all(schedules.map((schedule) => loadFlow(client, schedule))), schedules)
}

/** One of the app's own types that a system touches, though BRP can't read it. */
export type UnregisteredType = { typePath: string; name: string; resource: boolean }

/**
 * The app's own components and resources that some system reads or writes but that aren't
 * in the registry, so BRP can't see them. Schedules name every type a system touches,
 * registered or not, though a type no system touches can't be found this way.
 */
export function unregisteredOwnTypes(flows: Flow[], registry: Registry): UnregisteredType[] {
  const found = new Map<string, UnregisteredType>()
  for (const { types } of flows) {
    for (const { name, resource, message } of types) {
      // A message's queue is Bevy's own type, whatever it holds.
      if (message || name in registry || isEngineCrate(name.split('::')[0])) {
        continue
      }
      found.set(name, { typePath: name, name: name.replace(/\b\w+::/g, ''), resource })
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Every schedule's types, checked against the registry. */
export async function loadUnregisteredOwnTypes(client: BrpClient, registry: Registry) {
  const schedules = await listSchedules(client)
  return unregisteredOwnTypes(await Promise.all(schedules.map((schedule) => loadFlow(client, schedule))), registry)
}

/** The BRP method that describes a schedule's systems and what they touch. */
export const SCHEDULE_GRAPH = 'schedule.graph'

export async function listSchedules(client: BrpClient) {
  const { schedule_labels } = await client.call<{ schedule_labels: string[] }>('schedule.list')
  return schedule_labels.toSorted()
}

/**
 * Every schedule, and whether it runs any of the app's own systems. BRP names schedules
 * without their crate, so a schedule's systems are the only way to tell the app's from Bevy's.
 */
export async function listScheduleKinds(client: BrpClient) {
  const schedules = await listSchedules(client)
  const flows = await Promise.all(schedules.map((schedule) => loadFlow(client, schedule)))
  return schedules.map((label, i) => ({ label, own: hasOwnSystems(flows[i]) }))
}

export async function loadFlow(client: BrpClient, schedule: string) {
  const { schedule_data } = await client.call<{ schedule_data: RawGraph }>('schedule.graph', {
    schedule_label: schedule,
  })
  return buildFlow(schedule_data)
}
