import { describe, expect, test } from 'bun:test'
import {
  buildFlow,
  messageLabel,
  messageOf,
  type RawGraph,
  systemLabel,
  usedMessages,
  hasOwnSystems,
  unregisteredOwnTypes,
  withoutEngine,
} from './dataflow'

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
  conflicts: [{ system_1: 0, system_2: 1, conflicting_access: { Components: [1] } }],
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

  test('names the systems and types in each conflict', () => {
    expect(flow.conflicts).toEqual([{ systems: ['game::tick', 'game::heal'], types: ['game::Clock'] }])
  })

  test('keeps a conflict over the whole world, without types', () => {
    const conflicts = [{ system_1: 0, system_2: 3, conflicting_access: 'World' }]
    const world = buildFlow({ ...raw, conflicts })
    expect(world.conflicts).toEqual([{ systems: ['game::tick', 'game::everything'], types: [] }])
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
    expect(systemLabel('bevy_app::check<bevy_transform::GlobalTransform>')).toBe('check')
  })
})

describe('messages', () => {
  const queue = (message: string) => `bevy_ecs::message::messages::Messages<${message}>`
  const graph = (systems: RawGraph['systems']): RawGraph => ({
    components: [
      { name: 'bevy_ecs::resource::IsResource', required: [] },
      { name: queue('game::Order'), required: [0] },
      { name: 'game::Clock', required: [0] },
    ],
    systems,
    conflicts: [],
  })

  test('shortens a message type, inside generic arguments too', () => {
    expect(messageLabel({}, 'bevy_app::hierarchy::Check<bevy_transform::GlobalTransform>')).toBe(
      'Check<GlobalTransform>',
    )
  })

  test('reads the message type out of its queue', () => {
    expect(messageOf(queue('game::Order'))).toBe('game::Order')
    expect(messageOf(queue('game::Wrapped<game::Order>'))).toBe('game::Wrapped<game::Order>')
    expect(messageOf('game::Clock')).toBeUndefined()
    expect(buildFlow(graph([])).types).toEqual([])
  })

  test('marks a message queue in the flow', () => {
    const flow = buildFlow(graph([{ name: 'game::send', exclusive: false, filtered_accesses: [access([], [1])] }]))
    expect(flow.types.find(({ name }) => name === queue('game::Order'))).toMatchObject({ message: 'game::Order' })
  })

  test('names who writes and who reads each message, across schedules', () => {
    const update = buildFlow(
      graph([
        { name: 'game::send', exclusive: false, filtered_accesses: [access([], [1])] },
        { name: 'game::fill', exclusive: false, filtered_accesses: [access([1, 2], [])] },
      ]),
    )
    const fixed = buildFlow(graph([{ name: 'game::audit', exclusive: false, filtered_accesses: [access([1], [])] }]))

    expect(usedMessages([update, fixed])).toMatchObject([
      { typePath: 'game::Order', writers: ['send'], readers: ['audit', 'fill'] },
    ])
  })

  test('says which schedules use a message, and its queue’s name there', () => {
    const update = buildFlow(graph([{ name: 'game::send', exclusive: false, filtered_accesses: [access([], [1])] }]))
    const fixed = buildFlow(graph([{ name: 'game::fill', exclusive: false, filtered_accesses: [access([1], [])] }]))
    const other = buildFlow(graph([]))

    expect(usedMessages([update, other, fixed], ['Update', 'Startup', 'FixedUpdate'])).toMatchObject([
      { typePath: 'game::Order', queue: queue('game::Order'), schedules: ['FixedUpdate', 'Update'] },
    ])
  })

  test('lists the resources a message’s readers write, which may change when it is read', () => {
    const flow = buildFlow(
      graph([
        { name: 'game::fill', exclusive: false, filtered_accesses: [access([1], [2])] },
        { name: 'game::send', exclusive: false, filtered_accesses: [access([2], [1])] },
      ]),
    )

    expect(usedMessages([flow])).toMatchObject([
      { typePath: 'game::Order', writers: ['send'], readers: ['fill'], effects: ['game::Clock'] },
    ])
  })
})

describe('hasOwnSystems', () => {
  const flow = (...names: string[]) => ({
    systems: names.map((name) => ({ name, reads: [], writes: [], broad: false })),
    types: [],
    conflicts: [],
  })

  test("tells a schedule with the app's systems from one with only Bevy's", () => {
    expect(hasOwnSystems(flow('bevy_transform::systems::propagate', 'my_game::combat::fire'))).toBe(true)
    expect(hasOwnSystems(flow('bevy_transform::systems::propagate', 'bevy_time::update'))).toBe(false)
    expect(hasOwnSystems(flow())).toBe(false)
  })
})

describe('unregisteredOwnTypes', () => {
  const graph: RawGraph = {
    components: [
      { name: 'bevy_ecs::resource::IsResource', required: [] },
      { name: 'game::Clock', required: [0] },
      { name: 'game::Health', required: [] },
      { name: 'game::ring::Ring', required: [] },
      { name: 'bevy_render::Hidden', required: [] },
      { name: 'bevy_ecs::message::messages::Messages<game::Hit>', required: [0] },
      { name: 'game::Pool<game::Bullet>', required: [0] },
    ],
    systems: [{ name: 'game::tick', exclusive: false, filtered_accesses: [access([1, 2, 3, 4, 5], [6])] }],
    conflicts: [],
  }
  const registry = { 'game::Health': { typePath: 'game::Health', shortPath: 'Health', kind: 'Struct' as const } }

  test("finds the app's own types that systems touch but the registry lacks", () => {
    expect(unregisteredOwnTypes([buildFlow(graph)], registry)).toEqual([
      { typePath: 'game::Clock', name: 'Clock', resource: true },
      { typePath: 'game::Pool<game::Bullet>', name: 'Pool<Bullet>', resource: true },
      { typePath: 'game::ring::Ring', name: 'Ring', resource: false },
    ])
  })

  test('names each type once, though several schedules touch it', () => {
    expect(unregisteredOwnTypes([buildFlow(graph), buildFlow(graph)], registry)).toHaveLength(3)
  })
})

