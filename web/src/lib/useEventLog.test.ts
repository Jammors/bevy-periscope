import { expect, test } from 'bun:test'
import { addToLog, type LoggedEvent, MAX_EVENTS } from './useEventLog'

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
