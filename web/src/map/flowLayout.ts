import type { Flow, FlowSystem, FlowType } from '@/map/dataflow'

/** A system or type picked out, by hovering or selecting it. */
export type FlowFocus = { kind: 'system' | 'type'; name: string }

/** Passes of the ordering below. Each one moves rows less, and a few settle most graphs. */
const ORDER_PASSES = 6

/** The average of `positions`, or undefined when there are none. */
function mean(positions: number[]) {
  return positions.length === 0 ? undefined : positions.reduce((a, b) => a + b, 0) / positions.length
}

/**
 * Sorts `items` by the average position of what each connects to, keeping the current order
 * for ties and for items with no connections.
 */
function byNeighbours<T>(items: T[], neighbours: (item: T) => number[]) {
  const keyed = items.map((item, i) => ({ item, key: mean(neighbours(item)) ?? i }))
  return keyed.toSorted((a, b) => a.key - b.key).map(({ item }) => item)
}

/**
 * Orders systems and types so the lines between them cross less: each type moves next to the
 * systems that touch it, then each system next to its types, a few times over. This is the
 * usual way layered graphs are untangled.
 */
export function orderFlow(flow: Flow): Flow {
  let systems = flow.systems
  let types = flow.types
  for (let pass = 0; pass < ORDER_PASSES; pass++) {
    const systemRow = new Map(systems.map(({ name }, i) => [name, i]))
    types = byNeighbours(types, ({ readers, writers }) =>
      [...writers, ...readers].flatMap((name) => systemRow.get(name) ?? []),
    )
    const typeRow = new Map(types.map(({ name }, i) => [name, i]))
    systems = byNeighbours(systems, ({ reads, writes }) =>
      [...writes, ...reads].flatMap((name) => typeRow.get(name) ?? []),
    )
  }
  return { ...flow, systems, types }
}

/** The module a system is defined in, such as `my_game::combat`, without closures. */
export function moduleOf(system: string) {
  const parts = system.split('::').filter((part) => !part.startsWith('{{'))
  return parts.length > 1 ? parts.slice(0, -1).join('::') : ''
}

/** A module's name as a person reads it: its last part, such as `combat`. */
export function moduleLabel(module: string) {
  return module.split('::').at(-1) || 'Other'
}

export type SystemGroup = {
  module: string
  systems: FlowSystem[]
  /** Every type the group touches, and whether any system in it writes the type. */
  touches: Map<string, { writes: boolean; count: number }>
}

/**
 * Groups systems by module, keeping each group together where its systems sit on average,
 * so the order from `orderFlow` carries over.
 */
export function groupSystems(systems: FlowSystem[]): SystemGroup[] {
  const groups = new Map<string, { systems: FlowSystem[]; rows: number[] }>()
  systems.forEach((system, row) => {
    const module = moduleOf(system.name)
    const group = groups.get(module) ?? { systems: [], rows: [] }
    group.systems.push(system)
    group.rows.push(row)
    groups.set(module, group)
  })
  return [...groups]
    .toSorted(([, a], [, b]) => mean(a.rows)! - mean(b.rows)!)
    .map(([module, group]) => {
      const touches = new Map<string, { writes: boolean; count: number }>()
      for (const { reads, writes } of group.systems) {
        for (const type of writes) {
          const touch = touches.get(type) ?? { writes: false, count: 0 }
          touches.set(type, { writes: true, count: touch.count + 1 })
        }
        for (const type of reads) {
          const touch = touches.get(type) ?? { writes: false, count: 0 }
          touches.set(type, { ...touch, count: touch.count + 1 })
        }
      }
      return { module, systems: group.systems, touches }
    })
}

export type AccessShown = 'both' | 'reads' | 'writes'

export type FlowFilter = {
  /** Keeps systems and types whose names contain this, and what they connect to. */
  search: string
  access: AccessShown
  /** Keeps only types two systems contend for, and those systems. */
  conflictsOnly: boolean
}

export const NO_FILTER: FlowFilter = { search: '', access: 'both', conflictsOnly: false }

/** The systems and types directly connected to `focus`, and `focus` itself. */
export function neighbours(flow: Flow, focus: FlowFocus) {
  const systems = new Set<string>()
  const types = new Set<string>()
  if (focus.kind === 'system') {
    systems.add(focus.name)
    const system = flow.systems.find(({ name }) => name === focus.name)
    for (const type of [...(system?.reads ?? []), ...(system?.writes ?? [])]) types.add(type)
  } else {
    types.add(focus.name)
    const type = flow.types.find(({ name }) => name === focus.name)
    for (const system of [...(type?.readers ?? []), ...(type?.writers ?? [])]) systems.add(system)
  }
  return { systems, types }
}

/** Keeps the edges between `systems` and `types`, and drops whatever is left with none. */
function keep(flow: Flow, systems: Set<string>, types: Set<string>): Flow {
  const keptSystems = flow.systems
    .filter(({ name }) => systems.has(name))
    .map((system) => ({
      ...system,
      reads: system.reads.filter((type) => types.has(type)),
      writes: system.writes.filter((type) => types.has(type)),
    }))
  const keptTypes = flow.types
    .filter(({ name }) => types.has(name))
    .map((type) => ({
      ...type,
      readers: type.readers.filter((system) => systems.has(system)),
      writers: type.writers.filter((system) => systems.has(system)),
    }))
  return { ...flow, systems: keptSystems, types: keptTypes }
}

/**
 * Narrows the flow to what the filter asks for. `label` gives a type's short name, so a
 * search matches what's on screen.
 */
export function filterFlow(flow: Flow, filter: FlowFilter, label: (type: string) => string): Flow {
  let result = flow
  if (filter.access !== 'both') {
    const reads = filter.access === 'reads'
    result = {
      ...result,
      systems: result.systems.map((system) => ({
        ...system,
        reads: reads ? system.reads : [],
        writes: reads ? [] : system.writes,
      })),
      types: result.types.map((type) => ({
        ...type,
        readers: reads ? type.readers : [],
        writers: reads ? [] : type.writers,
      })),
    }
  }

  if (filter.conflictsOnly) {
    const types = new Set(result.conflicts.flatMap(({ types }) => types))
    const systems = new Set(result.conflicts.flatMap(({ systems }) => systems))
    result = keep(result, systems, types)
  }

  const needle = filter.search.trim().toLowerCase()
  if (needle) {
    const systems = new Set<string>()
    const types = new Set<string>()
    for (const system of result.systems) {
      if (system.name.toLowerCase().includes(needle)) {
        const near = neighbours(result, { kind: 'system', name: system.name })
        near.systems.forEach((name) => systems.add(name))
        near.types.forEach((name) => types.add(name))
      }
    }
    for (const type of result.types) {
      if (type.name.toLowerCase().includes(needle) || label(type.name).toLowerCase().includes(needle)) {
        const near = neighbours(result, { kind: 'type', name: type.name })
        near.systems.forEach((name) => systems.add(name))
        near.types.forEach((name) => types.add(name))
      }
    }
    result = keep(result, systems, types)
  }

  if (result === flow) {
    return flow
  }
  // Filters leave systems and types with nothing left to connect to, which only add noise.
  // That includes systems with exclusive access, which have no list of types to show.
  const touched = new Set(result.systems.flatMap(({ reads, writes }) => [...reads, ...writes]))
  return {
    ...result,
    systems: result.systems.filter(({ reads, writes }) => reads.length + writes.length > 0),
    types: result.types.filter(({ name }) => touched.has(name)),
  }
}

/** Types that some pair of systems contends for, with how many pairs. */
export function conflictCounts(flow: Flow) {
  const counts = new Map<string, number>()
  for (const { types } of flow.conflicts) {
    for (const type of types) {
      counts.set(type, (counts.get(type) ?? 0) + 1)
    }
  }
  return counts
}

/** How many types a system writes and reads, or how many systems write and read a type. */
export function accessCounts(item: FlowSystem | FlowType) {
  return 'reads' in item
    ? { writes: item.writes.length, reads: item.reads.length }
    : { writes: item.writers.length, reads: item.readers.length }
}

/** What the Flow view draws around a type or a system it's focused on. */
export type FocusColumns =
  | { kind: 'type'; type: FlowType; writers: FlowSystem[]; readers: FlowSystem[] }
  | { kind: 'system'; system: FlowSystem; reads: FlowType[]; writes: FlowType[] }

/**
 * The columns around `focus`: a type's writers on the left and readers on the right, or the
 * types a system reads on the left and writes on the right, so data flows left to right either
 * way. A system that both writes and reads a type shows on both sides. Systems sort by their
 * full path, so a module's systems sit together. Undefined when `focus` isn't in `flow`.
 */
export function focusColumns(flow: Flow, focus: FlowFocus): FocusColumns | undefined {
  if (focus.kind === 'type') {
    const type = flow.types.find(({ name }) => name === focus.name)
    if (!type) return undefined
    const byName = flow.systems.toSorted((a, b) => a.name.localeCompare(b.name))
    return {
      kind: 'type',
      type,
      writers: byName.filter(({ writes }) => writes.includes(type.name)),
      readers: byName.filter(({ reads }) => reads.includes(type.name)),
    }
  }
  const system = flow.systems.find(({ name }) => name === focus.name)
  if (!system) return undefined
  return {
    kind: 'system',
    system,
    reads: flow.types.filter(({ name }) => system.reads.includes(name)),
    writes: flow.types.filter(({ name }) => system.writes.includes(name)),
  }
}

/** The side list of the Flow view: types by kind, each A to Z, then systems by module. */
export function railSections(flow: Flow, label: (type: string) => string) {
  const types = flow.types
    .map((type) => ({ type, label: label(type.name) }))
    .toSorted((a, b) => a.label.localeCompare(b.label))
    .map(({ type }) => type)
  const systems = flow.systems.toSorted((a, b) => a.name.localeCompare(b.name))
  return {
    components: types.filter(({ resource, message }) => !resource && !message),
    resources: types.filter(({ resource, message }) => resource && !message),
    messages: types.filter(({ message }) => message),
    systems: groupSystems(systems).toSorted((a, b) => moduleLabel(a.module).localeCompare(moduleLabel(b.module))),
  }
}

/** The most connected types and systems, as places to start when nothing is selected. */
export function startingPoints(flow: Flow, count = 5) {
  const total = (item: FlowSystem | FlowType) => {
    const { writes, reads } = accessCounts(item)
    return writes + reads
  }
  const top = <T extends FlowSystem | FlowType>(items: T[]) =>
    items
      .filter((item) => total(item) > 0)
      .toSorted((a, b) => total(b) - total(a) || a.name.localeCompare(b.name))
      .slice(0, count)
  return { types: top(flow.types), systems: top(flow.systems) }
}
