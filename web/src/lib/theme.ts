import { useSyncExternalStore } from 'react'

export type Theme = 'day' | 'night'

// index.html reads this key too, so the saved theme applies before the first paint.
const STORAGE_KEY = 'periscope-theme'
const listeners = new Set<() => void>()

function current(): Theme {
  return document.documentElement.classList.contains('dark') ? 'night' : 'day'
}

export function setTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'night')
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Storage can be blocked. The theme still applies until the page reloads.
  }
  listeners.forEach((listener) => listener())
}

/** The active theme. Canvas and globe drawing depend on it, since they read colours once. */
export function useTheme(): Theme {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, current)
}
