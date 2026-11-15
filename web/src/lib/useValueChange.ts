import { useEffect, useRef, useState } from 'react'

const COUNT_MS = 450
// Enough for an f32, without the noise an f64 shows mid-count, like 0.30000000000000004.
const MAX_DECIMALS = 6

/**
 * How many times `text` has changed since the component mounted. Used as a React key,
 * it restarts the change animation, and the first render, at 0, doesn't flash.
 */
export function useChangeCount(text: string) {
  const previous = useRef(text)
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    if (previous.current !== text) {
      previous.current = text
      setChanges((count) => count + 1)
    }
  }, [text])
  return changes
}

function decimals(value: number) {
  const text = String(value)
  return text.includes('e') ? MAX_DECIMALS : (text.split('.')[1]?.length ?? 0)
}

/** A number partway from `from` to `to`, written with as many decimals as the longer of the two. */
export function countStep(from: number, to: number, progress: number) {
  if (progress >= 1) {
    return String(to)
  }
  const places = Math.min(MAX_DECIMALS, Math.max(decimals(from), decimals(to)))
  // Ease-out, so the count starts fast and settles on the new value.
  const eased = 1 - (1 - progress) ** 3
  return (from + (to - from) * eased).toFixed(places)
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Shows a number counting from its last value to its new one, or `text` for anything else. */
export function useCountUp(value: unknown, text: string) {
  const [shown, setShown] = useState(text)
  const previous = useRef(value)

  useEffect(() => {
    const from = previous.current
    previous.current = value
    if (typeof from !== 'number' || typeof value !== 'number' || from === value || reducedMotion()) {
      setShown(text)
      return
    }
    const started = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(1, (now - started) / COUNT_MS)
      setShown(countStep(from, value, progress))
      if (progress < 1) {
        frame = requestAnimationFrame(step)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [value, text])

  // Anything but a number changes at once, without waiting for the effect.
  return typeof value === 'number' ? shown : text
}
