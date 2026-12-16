import { useEffect, useRef, useState } from 'react'
import { stringifyJson } from '@/brp/json'
import { nextPollDelay } from '@/query/run'

/** Values by key, written out so two reads compare by content. */
export type Fingerprints = Map<string, string>

export function fingerprints(values: Map<string, unknown>): Fingerprints {
  return new Map([...values].map(([key, value]) => [key, stringifyJson(value)]))
}

/** The keys whose value differs between two reads. A key new to the second read hasn't changed. */
export function changedKeys(previous: Fingerprints | undefined, next: Fingerprints) {
  if (!previous) return []
  return [...next].filter(([key, text]) => previous.has(key) && previous.get(key) !== text).map(([key]) => key)
}

/** Adds one to the count of each changed key, keeping the rest. */
export function countChanges(counts: Map<string, number>, changed: string[]) {
  const next = new Map(counts)
  for (const key of changed) {
    next.set(key, (next.get(key) ?? 0) + 1)
  }
  return next
}

type Options = {
  /** Reads the current values, keyed like the rows they belong to. */
  read: () => Promise<Map<string, unknown>>
  running: boolean
  intervalMs: number
}

/**
 * Reads values again and again while `running`, and counts how many times each key's value
 * has changed, for `changeClass` to light up its row. BRP can't say what changed, so this
 * compares each read with the last. Like live queries, it waits longer after a slow read, so
 * the app stays free most of the time.
 */
export function useChangeCounts({ read, running, intervalMs }: Options) {
  const [counts, setCounts] = useState<Map<string, number>>(new Map())
  const latest = useRef(read)
  const previous = useRef<Fingerprints>(undefined)

  useEffect(() => {
    latest.current = read
  })

  useEffect(() => {
    if (!running || intervalMs <= 0) {
      // A gap in reading would show everything that changed meanwhile as one flash.
      previous.current = undefined
      return
    }
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function tick() {
      const started = performance.now()
      try {
        const next = fingerprints(await latest.current())
        if (stopped) return
        const changed = changedKeys(previous.current, next)
        previous.current = next
        if (changed.length > 0) {
          setCounts((current) => countChanges(current, changed))
        }
      } catch {
        // The next read tries again. A lost app shows its own warning.
      }
      if (!stopped) {
        timer = setTimeout(() => void tick(), nextPollDelay(intervalMs, performance.now() - started))
      }
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [running, intervalMs])

  return counts
}

/**
 * Counts how many times each key's value has changed across reads made elsewhere, such as a
 * live query's results. Only reads made while `running` are compared, and a new `scope`, such
 * as a different query, starts the comparison again.
 */
export function useChangesBetweenReads(values: Map<string, unknown> | undefined, running: boolean, scope: string) {
  const [counts, setCounts] = useState<Map<string, number>>(new Map())
  const previous = useRef<{ scope: string; prints: Fingerprints }>(undefined)

  useEffect(() => {
    if (!running || !values) {
      previous.current = undefined
      return
    }
    const prints = fingerprints(values)
    const changed = previous.current?.scope === scope ? changedKeys(previous.current.prints, prints) : []
    previous.current = { scope, prints }
    if (changed.length > 0) {
      setCounts((current) => countChanges(current, changed))
    }
  }, [values, running, scope])

  return counts
}
