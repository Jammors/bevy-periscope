import { useCallback, useEffect, useRef, useState } from 'react'
import { BrpError, type BrpClient } from '@/brp/client'
import { OBSERVE_EVENTS } from '@/brp/events'
import { stringifyJson } from '@/brp/json'

/** Events can fire every frame, so the log redraws at this pace instead. */
const FLUSH_MS = 100

/** The oldest events are dropped past this many, so a busy type can't grow the page forever. */
export const MAX_EVENTS = 1000

/**
 * Bevy keeps collecting a type's events after a watch stops, and hands them all over
 * when the next one starts. A batch this soon after starting is taken to be those.
 */
const BACKLOG_MS = 500

/**
 * Logged events as JSON, oldest first as they arrived, each with its type path, the time
 * Periscope received it, and whether Bevy kept it from before the watch.
 */
export function eventsToJson(events: LoggedEvent[]) {
  const exported = events.toReversed().map(({ typePath, receivedAt, kept, value }) => ({
    type: typePath,
    receivedAt: new Date(receivedAt).toISOString(),
    ...(kept && { kept }),
    value,
  }))
  return stringifyJson(exported, 2)
}

export type LoggedEvent = {
  id: number
  typePath: string
  value: unknown
  /** When Periscope received it. BRP doesn't say when it fired. */
  receivedAt: number
  /** Kept by Bevy from before this watch started. */
  kept: boolean
}

type EventLogOptions = {
  client: BrpClient
  /** The event types to watch. */
  types: string[]
  active: boolean
  /** Keeps watching, but holds new events back from the log. */
  paused: boolean
}

/** Adds a batch, newest first, keeping no more than `MAX_EVENTS`. */
export function addToLog(log: LoggedEvent[], batch: LoggedEvent[]) {
  return [...batch.toReversed(), ...log].slice(0, MAX_EVENTS)
}

/**
 * Watches each type in `types` while `active`, and keeps a log of what arrives. Only the
 * types that change start or stop, so the others don't lose their place.
 */
export function useEventLog({ client, types, active, paused }: EventLogOptions) {
  const [events, setEvents] = useState<LoggedEvent[]>([])
  const [held, setHeld] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [received, setReceived] = useState(0)
  const watches = useRef(new Map<string, AbortController>())
  const pending = useRef<LoggedEvent[]>([])
  const nextId = useRef(1)
  const isPaused = useRef(paused)
  const wanted = active ? types.join('\n') : ''

  useEffect(() => {
    isPaused.current = paused
  })

  // A new client is a new connection, so every watch starts again.
  useEffect(() => {
    const running = watches.current
    return () => {
      running.forEach((watch) => watch.abort())
      running.clear()
    }
  }, [client])

  useEffect(() => {
    const running = watches.current
    const next = new Set(wanted ? wanted.split('\n') : [])
    for (const [typePath, watch] of running) {
      if (!next.has(typePath)) {
        watch.abort()
        running.delete(typePath)
      }
    }
    for (const typePath of next) {
      if (running.has(typePath)) {
        continue
      }
      const watch = new AbortController()
      running.set(typePath, watch)
      const started = performance.now()
      let first = true
      setErrors((current) => {
        if (!(typePath in current)) {
          return current
        }
        const next = { ...current }
        delete next[typePath]
        return next
      })
      client
        .watch<unknown[]>(
          OBSERVE_EVENTS,
          { event: typePath },
          (values) => {
            const kept = first && performance.now() - started < BACKLOG_MS
            first = false
            const receivedAt = Date.now()
            for (const value of values) {
              pending.current.push({ id: nextId.current++, typePath, value, receivedAt, kept })
            }
          },
          watch.signal,
        )
        .catch((error: unknown) => {
          if (!watch.signal.aborted && error instanceof BrpError) {
            setErrors((current) => ({ ...current, [typePath]: error.message }))
          }
        })
        .finally(() => {
          // The stream ends when the app stops, and reconnecting brings a new client.
          if (running.get(typePath) === watch) {
            running.delete(typePath)
          }
        })
    }
  }, [client, wanted])

  useEffect(() => {
    const flush = setInterval(() => {
      const batch = pending.current
      if (isPaused.current) {
        pending.current = batch.slice(-MAX_EVENTS)
        setHeld(pending.current.length)
        return
      }
      if (batch.length > 0) {
        pending.current = []
        setEvents((log) => addToLog(log, batch))
        setReceived((count) => count + batch.length)
      }
      setHeld(0)
    }, FLUSH_MS)
    return () => clearInterval(flush)
  }, [])

  const clear = useCallback(() => {
    pending.current = []
    setEvents([])
    setHeld(0)
  }, [])

  return { events, held, errors, received, clear }
}
