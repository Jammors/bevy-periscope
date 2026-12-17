import { expect, test } from 'bun:test'
import { addToLog, eventsToJson, type LoggedEvent, MAX_EVENTS } from './useEventLog'

const event = (id: number): LoggedEvent => ({ id, typePath: 'game::Heartbeat', value: { id }, receivedAt: id, kept: false })

test('addToLog puts the newest first', () => {
  expect(addToLog([event(2), event(1)], [event(3), event(4)]).map(({ id }) => id)).toEqual([4, 3, 2, 1])
})

test('addToLog drops the oldest past the limit', () => {
  const log = Array.from({ length: MAX_EVENTS }, (_, i) => event(MAX_EVENTS - i))
  const next = addToLog(log, [event(MAX_EVENTS + 1)])
  expect(next).toHaveLength(MAX_EVENTS)
  expect(next[0].id).toBe(MAX_EVENTS + 1)
  expect(next.at(-1)?.id).toBe(2)
})

test('eventsToJson lists events oldest first, marking the ones Bevy kept', () => {
  const log = [event(2), { ...event(1), kept: true }]
  expect(JSON.parse(eventsToJson(log))).toEqual([
    { type: 'game::Heartbeat', receivedAt: '1970-01-01T00:00:00.001Z', kept: true, value: { id: 1 } },
    { type: 'game::Heartbeat', receivedAt: '1970-01-01T00:00:00.002Z', value: { id: 2 } },
  ])
})
