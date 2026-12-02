import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'

type Fullscreen = { full: boolean; toggle: () => void }

const FullscreenContext = createContext<Fullscreen | undefined>(undefined)

/**
 * Lets the cards inside fill the screen. The card covers the window, and the whole page goes
 * full screen behind it, rather than the card alone: menus and tooltips are drawn outside the
 * card, and an element in full screen hides everything that isn't inside it.
 *
 * One provider covers each tab, so switching Visualize's views keeps the screen filled.
 * Leaving the tab leaves full screen.
 */
export function FullscreenProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const [full, setFull] = useState(false)
  if (!active && full) {
    setFull(false)
  }

  // The browser's full screen follows the card out, however the card left it.
  const wasFull = useRef(false)
  useEffect(() => {
    if (wasFull.current && !full && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
    }
    wasFull.current = full
  }, [full])

  useEffect(() => {
    if (!full) {
      return
    }
    // The browser takes Escape to leave its full screen, and says so here.
    function handleChange() {
      if (!document.fullscreenElement) {
        setFull(false)
      }
    }
    // Without the browser's full screen, Escape reaches the page. Anything that used it first,
    // such as an edit being undone, stops it before it gets here.
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setFull(false)
      }
    }
    document.addEventListener('fullscreenchange', handleChange)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('fullscreenchange', handleChange)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [full])

  const value = useMemo(
    () => ({
      full,
      toggle: () => {
        if (full) {
          setFull(false)
          return
        }
        setFull(true)
        // The card fills the window either way, so a browser that refuses still gets most of it.
        void document.documentElement.requestFullscreen?.().catch(() => {})
      },
    }),
    [full],
  )
  return <FullscreenContext.Provider value={value}>{children}</FullscreenContext.Provider>
}

/** Whether the card can fill the screen, and whether it does. Undefined outside a provider. */
export function useFullscreen() {
  return useContext(FullscreenContext)
}
