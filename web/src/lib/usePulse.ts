import { useEffect, useRef } from 'react'

const CYCLE_MS = 2400
const FRAME_MS = 33

/** Where a ring is in its cycle: `spread` runs from 0 to 1 as it grows and fades. */
export function pulseAt(timeMs: number) {
  const progress = (timeMs % CYCLE_MS) / CYCLE_MS
  // Ease-out, so a ring leaves quickly and settles as it fades.
  const spread = 1 - (1 - progress) ** 2
  return { spread, opacity: 0.9 * (1 - spread) }
}

export type Pulse = ReturnType<typeof pulseAt>

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Calls `onFrame` about 30 times a second while `running`, unless motion is reduced. */
export function usePulse(running: boolean, onFrame: (pulse: Pulse) => void) {
  const frame = useRef(onFrame)

  useEffect(() => {
    frame.current = onFrame
  })

  useEffect(() => {
    if (!running || reducedMotion()) {
      return
    }
    let request: number
    let last = 0
    const step = (time: number) => {
      if (time - last >= FRAME_MS) {
        last = time
        frame.current(pulseAt(time))
      }
      request = requestAnimationFrame(step)
    }
    request = requestAnimationFrame(step)
    return () => cancelAnimationFrame(request)
  }, [running])
}
