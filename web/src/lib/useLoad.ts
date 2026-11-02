import { useCallback, useEffect, useState } from 'react'

type Settled<T> = { load: () => Promise<T>; attempt: number } & (
  | { data: T; error?: undefined }
  | { data?: undefined; error: string }
)

type LoadState<T> =
  | { status: 'loading'; data?: T; error?: undefined }
  | { status: 'ready'; data: T; error?: undefined }
  | { status: 'failed'; data?: undefined; error: string }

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
        if (!stale) setSettled({ load, attempt, error: String(error) })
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
