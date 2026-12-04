import { describe, expect, test } from 'bun:test'
import type { Flow, FlowSystem, FlowType } from './dataflow'
import {
  accessCounts,
  conflictCounts,
  filterFlow,
  focusColumns,
  groupSystems,
  moduleLabel,
  moduleOf,
  NO_FILTER,
  neighbours,
  orderFlow,
  railSections,
  startingPoints,
} from './flowLayout'

/** Builds a flow from systems alone, filling in who touches each type. */
function flowOf(systems: Omit<FlowSystem, 'broad'>[], conflicts: Flow['conflicts'] = []): Flow {
  const types = new Map<string, FlowType>()
  const typeFor = (name: string) => {
    const type = types.get(name) ?? { name, resource: false, readers: [], writers: [] }
    types.set(name, type)
    return type
  }
  for (const { name, reads, writes } of systems) {
    writes.forEach((type) => typeFor(type).writers.push(name))
    reads.forEach((type) => typeFor(type).readers.push(name))
  }
  return {
    systems: systems.map((system) => ({ ...system, broad: false })),
    types: [...types.values()].toSorted((a, b) => a.name.localeCompare(b.name)),
    conflicts,
  }
}

const names = (items: { name: string }[]) => items.map(({ name }) => name)

/** How many pairs of lines cross between the two columns. */
function crossings(flow: Flow) {
  const typeRow = new Map(flow.types.map(({ name }, i) => [name, i]))
  const edges = flow.systems.flatMap(({ reads, writes }, row) =>
    [...reads, ...writes].map((type) => [row, typeRow.get(type)!] as const),
  )
  let count = 0
  for (const [a, b] of edges) {
    for (const [c, d] of edges) {
      if (a < c && b > d) count++
    }
  }
  return count
}

describe('orderFlow', () => {
  test('untangles lines that cross in alphabetical order', () => {
    const flow = flowOf([
      { name: 'a', reads: ['z'], writes: [] },
      { name: 'b', reads: ['y'], writes: [] },
      { name: 'c', reads: ['x'], writes: [] },
    ])

    expect(crossings(flow)).toBe(3)
    expect(crossings(orderFlow(flow))).toBe(0)
  })

  test('keeps every system and type', () => {
    const flow = flowOf([
      { name: 'a', reads: ['x', 'y'], writes: ['z'] },
      { name: 'b', reads: [], writes: ['x'] },
      { name: 'c', reads: ['z'], writes: [] },
    ])
    const ordered = orderFlow(flow)

    expect(names(ordered.systems).toSorted()).toEqual(['a', 'b', 'c'])
    expect(names(ordered.types).toSorted()).toEqual(['x', 'y', 'z'])
  })
})

describe('groups', () => {
  test('reads a system’s module, without closures', () => {
    expect(moduleOf('game::combat::fire')).toBe('game::combat')
    expect(moduleOf('game::combat::fire::{{closure}}')).toBe('game::combat')
    expect(moduleOf('fire')).toBe('')
    expect(moduleLabel('game::combat')).toBe('combat')
    expect(moduleLabel('')).toBe('Other')
  })

  test('groups systems by module, with what each group touches', () => {
    const flow = flowOf([
      { name: 'game::combat::fire', reads: ['Ammo'], writes: ['Health'] },
      { name: 'game::ai::think', reads: ['Health'], writes: [] },
      { name: 'game::combat::reload', reads: [], writes: ['Ammo'] },
    ])
    const [combat, ai] = groupSystems(flow.systems)

    expect(combat.module).toBe('game::combat')
    expect(names(combat.systems)).toEqual(['game::combat::fire', 'game::combat::reload'])
    expect(combat.touches.get('Ammo')).toEqual({ writes: true, count: 2 })
    expect(combat.touches.get('Health')).toEqual({ writes: true, count: 1 })
    expect(ai.touches.get('Health')).toEqual({ writes: false, count: 1 })
  })
})

describe('filterFlow', () => {
  const flow = flowOf(
    [
      { name: 'game::fire', reads: ['Ammo'], writes: ['Health'] },
      { name: 'game::heal', reads: [], writes: ['Health'] },
      { name: 'game::reload', reads: [], writes: ['Ammo'] },
      { name: 'game::clock', reads: [], writes: ['Time'] },
    ],
    [{ systems: ['game::fire', 'game::heal'], types: ['Health'] }],
  )
  const label = (type: string) => type

  test('changes nothing without a filter', () => {
    expect(filterFlow(flow, NO_FILTER, label)).toBe(flow)
  })

  test('shows only writes or only reads, dropping what is left unconnected', () => {
    const reads = filterFlow(flow, { ...NO_FILTER, access: 'reads' }, label)

    expect(names(reads.systems)).toEqual(['game::fire'])
    expect(names(reads.types)).toEqual(['Ammo'])
  })

  test('keeps a search match and what it connects to', () => {
    const found = filterFlow(flow, { ...NO_FILTER, search: 'clock' }, label)

    expect(names(found.systems)).toEqual(['game::clock'])
    expect(names(found.types)).toEqual(['Time'])
    expect(names(filterFlow(flow, { ...NO_FILTER, search: 'ammo' }, label).systems)).toEqual([
      'game::fire',
      'game::reload',
    ])
  })

  test('keeps only the types systems contend for', () => {
    const conflicts = filterFlow(flow, { ...NO_FILTER, conflictsOnly: true }, label)

    expect(names(conflicts.systems)).toEqual(['game::fire', 'game::heal'])
    expect(names(conflicts.types)).toEqual(['Health'])
    expect(conflicts.systems[0].reads).toEqual([])
  })
})

describe('counts', () => {
  const flow = flowOf(
    [
      { name: 'fire', reads: ['Ammo'], writes: ['Health'] },
      { name: 'heal', reads: [], writes: ['Health'] },
    ],
    [{ systems: ['fire', 'heal'], types: ['Health'] }],
  )

  test('counts reads and writes for systems and types', () => {
    expect(accessCounts(flow.systems[0])).toEqual({ writes: 1, reads: 1 })
    expect(accessCounts(flow.types.find(({ name }) => name === 'Health')!)).toEqual({ writes: 2, reads: 0 })
  })

  test('counts conflicting pairs per type', () => {
    expect(conflictCounts(flow)).toEqual(new Map([['Health', 1]]))
  })

  test('finds what a focus connects to', () => {
    expect(neighbours(flow, { kind: 'system', name: 'fire' })).toEqual({
      systems: new Set(['fire']),
      types: new Set(['Ammo', 'Health']),
    })
  })
})

describe('focusColumns', () => {
  const flow = flowOf([
    { name: 'game::ui::fire', reads: ['Ammo'], writes: ['Health'] },
    { name: 'game::combat::reload', reads: [], writes: ['Ammo'] },
    { name: 'game::combat::aim', reads: ['Ammo'], writes: ['Ammo'] },
  ])

  test('puts a type between its writers and readers, sorted so modules sit together', () => {
    const columns = focusColumns(flow, { kind: 'type', name: 'Ammo' })

    expect(columns?.kind).toBe('type')
    if (columns?.kind !== 'type') return
    expect(names(columns.writers)).toEqual(['game::combat::aim', 'game::combat::reload'])
    expect(names(columns.readers)).toEqual(['game::combat::aim', 'game::ui::fire'])
  })

  test('puts a system between the types it reads and the ones it writes', () => {
    const columns = focusColumns(flow, { kind: 'system', name: 'game::ui::fire' })

    expect(columns?.kind).toBe('system')
    if (columns?.kind !== 'system') return
    expect(names(columns.reads)).toEqual(['Ammo'])
    expect(names(columns.writes)).toEqual(['Health'])
  })

  test('is undefined for a focus the flow lacks, such as one a filter hid', () => {
    expect(focusColumns(flow, { kind: 'type', name: 'Gone' })).toBeUndefined()
    expect(focusColumns(flow, { kind: 'system', name: 'gone' })).toBeUndefined()
  })
})

describe('railSections', () => {
  test('splits types by kind, A to Z by label, and groups systems by module', () => {
    const flow = flowOf([
      { name: 'game::world::tick', reads: ['b::Clock', 'Messages<Hit>'], writes: ['a::Zone'] },
      { name: 'game::combat::fire', reads: [], writes: ['c::Armor'] },
    ])
    flow.types.find(({ name }) => name === 'b::Clock')!.resource = true
    const queue = flow.types.find(({ name }) => name === 'Messages<Hit>')!
    Object.assign(queue, { resource: true, message: 'Hit' })
    const sections = railSections(flow, (name) => name.split('::').at(-1)!)

    expect(names(sections.components)).toEqual(['c::Armor', 'a::Zone'])
    expect(names(sections.resources)).toEqual(['b::Clock'])
    expect(names(sections.messages)).toEqual(['Messages<Hit>'])
    expect(sections.systems.map(({ module }) => module)).toEqual(['game::combat', 'game::world'])
  })
})

describe('startingPoints', () => {
  test('picks the most connected types and systems, skipping ones with none', () => {
    const flow = flowOf([
      { name: 'fire', reads: ['Ammo', 'Aim'], writes: ['Health'] },
      { name: 'heal', reads: [], writes: ['Health'] },
      { name: 'idle', reads: [], writes: [] },
    ])
    const start = startingPoints(flow, 2)

    expect(names(start.types)).toEqual(['Health', 'Aim'])
    expect(names(start.systems)).toEqual(['fire', 'heal'])
  })
})
