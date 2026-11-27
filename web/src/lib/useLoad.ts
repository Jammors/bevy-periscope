import { useCallback, useEffect, useState } from 'react'

export type Settled<T> = { load: () => Promise<T>; attempt: number } & (
  | { data: T; error?: undefined }
  | { data?: undefined; error: string }
)

type LoadState<T> =
  | { status: 'loading'; data?: T; error?: undefined }
  | { status: 'ready'; data: T; error?: undefined }
  | { status: 'failed'; data?: undefined; error: string }

/** A request that ran past its time limit, which means the app was busy, not gone. */
export function isTimeout(error: unknown) {
  return error instanceof DOMException && error.name === 'TimeoutError'
}

/**
 * What a failed load leaves: the error, unless a reload timed out. Then the last data stays,
 * so the view stays ready and live refresh tries again, instead of stopping for good.
 */
export function settleFailure<T>(current: Settled<T> | undefined, load: () => Promise<T>, attempt: number, error: unknown): Settled<T> {
  if (isTimeout(error) && current?.load === load && current.error === undefined) {
    return { load, attempt, data: current.data }
  }
  return { load, attempt, error: String(error) }
}

/**
 * Runs `load` on mount and whenever it changes, so callers should memoize it.
 * While `reload` runs, the previous data stays available.
 */
export function useLoad<T>(load: () => Promise<T>) {
  const [settled, setSettled] = useState<Settled<T>>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stale = false
    load().then(
      (data) => {
        if (!stale) setSettled({ load, attempt, data })
      },
      (error: unknown) => {
        if (!stale) setSettled((current) => settleFailure<T>(current, load, attempt, error))
      },
    )
    return () => {
      stale = true
    }
  }, [load, attempt])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  return { ...toState(settled, load, attempt), reload }
}

function toState<T>(
  settled: Settled<T> | undefined,
  load: () => Promise<T>,
  attempt: number,
): LoadState<T> {
  if (settled?.load !== load) {
    return { status: 'loading' }
  }
  if (settled.attempt !== attempt) {
    return { status: 'loading', data: settled.data }
  }
  return settled.error === undefined
    ? { status: 'ready', data: settled.data as T }
    : { status: 'failed', error: settled.error }
}
