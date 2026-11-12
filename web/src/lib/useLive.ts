import { useEffect, useRef, useState } from 'react'
import { nextPollDelay } from '@/query/run'

/** How often a live view refreshes, before any slowing down for slow loads. */
export const LIVE_MS = 1000
/** Every update reads the whole map, so a bigger world has to opt in. */
const AUTO_LIVE_LIMIT = 20_000

type LiveOptions = {
  /** How many entities the view shows, which sets the default. */
  count: number
  /** How long the last load took, if one has finished. */
  loadMs: number | undefined
  /** False while a load is running or the view is hidden. */
  running: boolean
  onTick: () => void
  /** Starts at this interval instead of the default for `count`, such as 0 to start off. */
  initialMs?: number
}

/** Runs `onTick` on an interval that the user picks, slowing down if loads are slow. */
export function useLive({ count, loadMs, running, onTick, initialMs }: LiveOptions) {
  const [chosen, setChosen] = useState(initialMs)
  const tick = useRef(onTick)
  const intervalMs = chosen ?? (count <= AUTO_LIVE_LIMIT ? LIVE_MS : 0)
  const delayMs =
    intervalMs > 0 && loadMs !== undefined ? nextPollDelay(intervalMs, loadMs) : undefined

  useEffect(() => {
    tick.current = onTick
  })

  useEffect(() => {
    if (!running || delayMs === undefined) {
      return
    }
    const timer = setTimeout(() => tick.current(), delayMs)
    return () => clearTimeout(timer)
  }, [delayMs, running])

  return { intervalMs, slowed: delayMs !== undefined && delayMs > intervalMs, choose: setChosen }
}
