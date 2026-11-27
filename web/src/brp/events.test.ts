import { describe, expect, test } from 'bun:test'
import type { Registry } from '@/schema/registry'
import {
  describeSendError,
  eventTypes,
  formatWatched,
  MAX_WATCHED,
  messageCandidates,
  parseWatched,
  resolveType,
  safeToWatch,
} from './events'

const ref = (typePath: string) => ({ type: { $ref: `#/$defs/${typePath}` } })

const registry: Registry = {
  'game::Heartbeat': { typePath: 'game::Heartbeat', shortPath: 'Heartbeat', kind: 'Struct', reflectTypes: ['Event'] },
  'game::Signal': {
    typePath: 'game::Signal',
    shortPath: 'Signal',
    kind: 'Struct',
    reflectTypes: ['Event'],
    properties: { handle: ref('game::Handle') },
  },
  'game::Handle': { typePath: 'game::Handle', shortPath: 'Handle', kind: 'Value' },
  'bevy_ui::Activate': {
    typePath: 'bevy_ui::Activate',
    shortPath: 'Activate',
    crateName: 'bevy_ui',
    kind: 'Struct',
    reflectTypes: ['Event'],
  },
  'game::Announcement': { typePath: 'game::Announcement', shortPath: 'Announcement', kind: 'Struct' },
  'game::Health': { typePath: 'game::Health', shortPath: 'Health', kind: 'Struct', reflectTypes: ['Component'] },
  'u32': { typePath: 'u32', shortPath: 'u32', kind: 'Value', reflectTypes: ['Serialize'] },
}

describe('eventTypes', () => {
  test("lists the app's own events first, then Bevy's", () => {
    expect(eventTypes(registry).map(({ shortPath, engine }) => [shortPath, engine])).toEqual([
      ['Heartbeat', false],
      ['Signal', false],
      ['Activate', true],
    ])
  })

  test("won't watch an event Bevy can't serialize, since that stops the app", () => {
    const observable = Object.fromEntries(eventTypes(registry).map((type) => [type.shortPath, type.observable]))
    expect(observable).toEqual({ Heartbeat: true, Signal: false, Activate: true })
  })

  test('checks every variant of an enum event', () => {
    const withEnum: Registry = {
      ...registry,
      'game::Change': {
        typePath: 'game::Change',
        shortPath: 'Change',
        kind: 'Enum',
        reflectTypes: ['Event'],
        oneOf: [{ shortPath: 'None' }, { shortPath: 'Some', kind: 'Tuple', prefixItems: [ref('game::Handle')] }],
      },
    }
    expect(eventTypes(withEnum).find((type) => type.shortPath === 'Change')?.observable).toBe(false)
  })
})

test('messageCandidates offers types that are not components, resources or events', () => {
  expect(messageCandidates(registry).map(({ shortPath }) => shortPath)).toEqual(['Announcement'])
})

test('resolveType takes a full path or an unambiguous short name', () => {
  const types = eventTypes(registry)
  expect(resolveType(types, 'Heartbeat')).toBe('game::Heartbeat')
  expect(resolveType(types, 'bevy_ui::Activate')).toBe('bevy_ui::Activate')
  expect(resolveType(types, 'Nothing')).toBeUndefined()
})

test('describeSendError explains a type that is not registered as a message or event', () => {
  expect(describeSendError('Message `game::Health` is not reflectable')).toContain('#[reflect(Message)]')
  expect(describeSendError('Event `game::Health` is not reflectable')).toContain('#[reflect(Event)]')
  expect(describeSendError('game::Heartbeat is invalid: missing field')).toBe('game::Heartbeat is invalid: missing field')
})

test('the watch param round-trips type paths, commas and all', () => {
  const types = ['game::Heartbeat', 'game::Pair<a::B, c::D>']
  expect(parseWatched(formatWatched(types))).toEqual(types)
  expect(formatWatched([])).toBeUndefined()
  expect(parseWatched(undefined)).toEqual([])
})

test('safeToWatch drops types Bevy would panic on, and caps the rest', () => {
  const types = eventTypes(registry)
  expect(safeToWatch(types, ['game::Signal', 'game::Gone', 'game::Heartbeat'])).toEqual(['game::Heartbeat'])
  const many = Array.from({ length: MAX_WATCHED + 2 }, (_, i) => `game::Tick${i}`)
  const ticks = eventTypes(
    Object.fromEntries(
      many.map((typePath) => [typePath, { typePath, shortPath: typePath, kind: 'Struct', reflectTypes: ['Event'] }]),
    ),
  )
  expect(safeToWatch(ticks, many)).toEqual(many.slice(0, MAX_WATCHED))
})
