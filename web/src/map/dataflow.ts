import type { BrpClient } from '@/brp/client'
import { IS_RESOURCE } from '@/brp/world'
import { isEngineCrate } from '@/schema/registry'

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

export type FlowType = { name: string; resource: boolean; readers: string[]; writers: string[] }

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
      type = { name: component.name, resource, readers: [], writers: [] }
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

/** The part of a system's path a person recognises, such as `advance_clock`. */
export function systemLabel(name: string) {
  return name.split('::').filter((part) => !part.startsWith('{{')).at(-1) ?? name
}

export async function listSchedules(client: BrpClient) {
  const { schedule_labels } = await client.call<{ schedule_labels: string[] }>('schedule.list')
  return schedule_labels.toSorted()
}

export async function loadFlow(client: BrpClient, schedule: string) {
  const { schedule_data } = await client.call<{ schedule_data: RawGraph }>('schedule.graph', {
    schedule_label: schedule,
  })
  return buildFlow(schedule_data)
}
