import { describe, expect, test } from 'bun:test'
import type { Flow } from '@/map/dataflow'
import type { Registry } from '@/schema/registry'
import { ref, registry } from '@/schema/testSchema'
import { messagesIn, scheduleUses, typeRoles, typeRows, typeShape } from '@/schema/typeInfo'

const reflected = (typePath: string, reflectTypes: string[], crateName?: string) => ({
  typePath,
  shortPath: typePath.split('::').at(-1)!,
  kind: 'Struct',
  reflectTypes,
  crateName,
})

const roles: Registry = {
  'game::Health': reflected('game::Health', ['Component'], 'game'),
  'game::Score': reflected('game::Score', ['Component', 'Resource'], 'game'),
  'game::Alarm': reflected('game::Alarm', ['Event'], 'game'),
  'game::Order': reflected('game::Order', [], 'game'),
  'game::Stats': reflected('game::Stats', [], 'game'),
  'bevy_transform::Transform': reflected('bevy_transform::Transform', ['Component'], 'bevy_transform'),
}

describe('typeRoles', () => {
  test('reads components, resources and events from the registry, and messages from the schedules', () => {
    const messages = new Set(['game::Order'])
    expect(typeRoles(roles, 'game::Health', messages)).toEqual(['component'])
    // Resources reflect as components too, but are only resources.
    expect(typeRoles(roles, 'game::Score', messages)).toEqual(['resource'])
    expect(typeRoles(roles, 'game::Alarm', messages)).toEqual(['event'])
    expect(typeRoles(roles, 'game::Order', messages)).toEqual(['message'])
    expect(typeRoles(roles, 'game::Stats', messages)).toEqual([])
  })
})

describe('typeRows', () => {
  const messages = new Set(['game::Order', 'bevy_ecs::Unregistered'])

  test('lists types with a role, and marks Bevy’s own', () => {
    const rows = typeRows(roles, messages)
    expect(rows.map(({ typePath }) => typePath)).toEqual([
      'game::Alarm',
      'game::Health',
      'game::Order',
      'game::Score',
      'bevy_transform::Transform',
      'bevy_ecs::Unregistered',
    ])
    expect(rows.find(({ typePath }) => typePath === 'bevy_transform::Transform')?.engine).toBe(true)
  })

  test('names a message the registry lacks by dropping its module path', () => {
    expect(typeRows(roles, messages).find(({ typePath }) => typePath === 'bevy_ecs::Unregistered')?.name).toBe(
      'Unregistered',
    )
  })

  test('lists every registered type when asked', () => {
    expect(typeRows(roles, messages, true).map(({ typePath }) => typePath)).toContain('game::Stats')
  })
})

describe('typeShape', () => {
  test('lists a struct’s fields and the types they hold', () => {
    expect(typeShape(registry, 'Health')).toEqual({
      kind: 'fields',
      fields: [
        { label: 'current', typePath: 'f32' },
        { label: 'max', typePath: 'f32' },
      ],
    })
  })

  test('numbers a tuple struct’s fields', () => {
    expect(typeShape(registry, 'Position')).toEqual({ kind: 'fields', fields: [{ label: '0', typePath: 'Vec3' }] })
  })

  test('lists an enum’s variants with their fields', () => {
    expect(typeShape(registry, 'Faction')).toEqual({
      kind: 'variants',
      variants: [
        { name: 'Neutral', fields: [] },
        { name: 'Player', fields: [{ label: 'team', typePath: 'u32' }] },
        { name: 'Enemy', fields: [{ label: '0', typePath: 'String' }] },
      ],
    })
  })

  test('gives a list or map the types it holds', () => {
    const lists: Registry = {
      Scores: { typePath: 'Scores', shortPath: 'Scores', kind: 'Map', keyType: ref('String'), valueType: ref('u32') },
    }
    expect(typeShape(lists, 'Scores')).toEqual({
      kind: 'items',
      parts: [
        { label: 'Keys', typePath: 'String' },
        { label: 'Values', typePath: 'u32' },
      ],
    })
  })

  test('has no parts for a plain value, or a type the registry lacks', () => {
    expect(typeShape(registry, 'f32')).toEqual({ kind: 'value' })
    expect(typeShape(registry, 'game::Missing')).toEqual({ kind: 'value' })
  })
})

describe('scheduleUses and messagesIn', () => {
  const flow = (types: Flow['types']): Flow => ({ systems: [], types, conflicts: [] })
  const queue = 'bevy_ecs::message::messages::Messages<game::Order>'
  const flows = [
    {
      schedule: 'Update',
      flow: flow([
        { name: 'game::Health', resource: false, readers: ['game::heal'], writers: ['game::hurt'] },
        { name: queue, resource: true, message: 'game::Order', readers: ['game::obey'], writers: ['game::command'] },
      ]),
    },
    { schedule: 'PostUpdate', flow: flow([{ name: 'game::Health', resource: false, readers: [], writers: [] }]) },
  ]

  test('finds the systems that read and write a type, in each schedule that uses it', () => {
    expect(scheduleUses(flows, 'game::Health')).toEqual([
      { schedule: 'Update', node: 'game::Health', readers: ['game::heal'], writers: ['game::hurt'] },
    ])
  })

  test('finds a message through its queue', () => {
    expect(scheduleUses(flows, 'game::Order')).toEqual([
      { schedule: 'Update', node: queue, readers: ['game::obey'], writers: ['game::command'] },
    ])
    expect(messagesIn(flows)).toEqual(new Set(['game::Order']))
  })
})
