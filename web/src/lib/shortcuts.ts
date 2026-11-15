import { useEffect, useRef } from 'react'

/** The palette's key, the way each system writes it. */
export const PALETTE_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

export function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

/** Whether a key press belongs to something else: a field, an open dialog, or a key combination. */
function belongsElsewhere(event: KeyboardEvent) {
  return (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    isTyping(event.target) ||
    (event.target instanceof Element && event.target.closest('[role=dialog], [role=alertdialog]') !== null)
  )
}

/** Page-wide single-key shortcuts, by `KeyboardEvent.key`, while `enabled`. */
export function useShortcuts(handlers: Record<string, () => void>, enabled: boolean) {
  // Read when a key is pressed, so handlers can change on every render without re-listening.
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })

  useEffect(() => {
    if (!enabled) {
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      const handler = latest.current[event.key]
      if (handler && !belongsElsewhere(event)) {
        event.preventDefault()
        handler()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [enabled])
}
