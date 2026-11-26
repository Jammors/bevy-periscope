import { describe, expect, test } from 'bun:test'
import { buildFlow, type RawGraph, systemLabel, withoutEngine } from './dataflow'

const access = (reads: number[], writes: number[], inverted = false) => ({
  access: { reads, writes, reads_inverted: inverted, writes_inverted: false },
})

const raw: RawGraph = {
  components: [
    { name: 'bevy_ecs::resource::IsResource', required: [] },
    { name: 'game::Clock', required: [0] },
    { name: 'game::Health', required: [] },
  ],
  systems: [
    { name: 'game::tick', exclusive: false, filtered_accesses: [access([1], [1])] },
    { name: 'game::heal', exclusive: false, filtered_accesses: [access([1, 2, 0], [2])] },
    { name: 'bevy_time::update', exclusive: false, filtered_accesses: [access([2], [])] },
    { name: 'game::everything', exclusive: true, filtered_accesses: [] },
  ],
  conflicts: [{}],
}

describe('buildFlow', () => {
  const flow = buildFlow(raw)
  const system = (name: string) => flow.systems.find((item) => item.name === name)!
  const type = (name: string) => flow.types.find((item) => item.name === name)!

  test('names reads and writes, and a write is not also a read', () => {
    expect(system('game::tick')).toMatchObject({ reads: [], writes: ['game::Clock'] })
    expect(system('game::heal')).toMatchObject({ reads: ['game::Clock'], writes: ['game::Health'] })
  })

  test('marks resources, and hides the resource marker itself', () => {
    expect(type('game::Clock').resource).toBe(true)
    expect(type('game::Health').resource).toBe(false)
    expect(flow.types).toHaveLength(2)
  })

  test('lists who reads and writes a type', () => {
    expect(type('game::Clock')).toMatchObject({ writers: ['game::tick'], readers: ['game::heal'] })
  })

  test('flags exclusive and all-access systems', () => {
    expect(system('game::everything').broad).toBe(true)
    expect(system('game::tick').broad).toBe(false)
    const inverted = buildFlow({ ...raw, systems: [{ name: 'a', exclusive: false, filtered_accesses: [access([], [], true)] }] })
    expect(inverted.systems[0].broad).toBe(true)
  })

  test('keeps a system added twice apart', () => {
    const twice = buildFlow({
      ...raw,
      systems: [
        { name: 'game::tick', exclusive: false, filtered_accesses: [access([], [1])] },
        { name: 'game::tick', exclusive: false, filtered_accesses: [access([1], [])] },
      ],
    })
    const names = twice.systems.map(({ name }) => name)
    expect(new Set(names).size).toBe(2)
    const clock = twice.types.find(({ name }) => name === 'game::Clock')!
    expect(clock.writers).toHaveLength(1)
    expect(clock.readers).toHaveLength(1)
    expect(clock.writers[0]).not.toBe(clock.readers[0])
  })

  test('counts conflicts', () => {
    expect(flow.conflicts).toBe(1)
  })
})

describe('withoutEngine', () => {
  test('drops Bevy systems and types only they touch', () => {
    const flow = withoutEngine(buildFlow(raw))

    expect(flow.systems.map(({ name }) => name)).not.toContain('bevy_time::update')
    expect(flow.types).toHaveLength(2)
  })
})

describe('systemLabel', () => {
  test('keeps the function name, and skips closures', () => {
    expect(systemLabel('game::systems::tick')).toBe('tick')
    expect(systemLabel('game::main::{{closure}}')).toBe('main')
  })
})
