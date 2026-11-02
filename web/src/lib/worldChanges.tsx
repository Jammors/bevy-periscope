import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from 'react'

/** Announced when a change could affect any view, such as a spawn or despawn. */
export const ANY_TYPE = '*'

type Listener = (typePath: string) => void

type WorldChanges = {
  notify: (typePath: string) => void
  subscribe: (listener: Listener) => () => void
}

const WorldChangesContext = createContext<WorldChanges | undefined>(undefined)

/** Lets a write made in one view reach every other view that shows the same data. */
export function WorldChangesProvider({ children }: { children: ReactNode }) {
  const value = useMemo<WorldChanges>(() => {
    const listeners = new Set<Listener>()
    return {
      notify: (typePath) => listeners.forEach((listener) => listener(typePath)),
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }
  }, [])
  return <WorldChangesContext.Provider value={value}>{children}</WorldChangesContext.Provider>
}

/** Returns the function that announces a write to the given type. */
export function useNotifyWorldChange() {
  const changes = useContext(WorldChangesContext)
  return changes?.notify ?? (() => {})
}

/**
 * Reloads after a write to one of `types`, or to any type if none are given. A
 * hidden view waits until it is shown, so one edit can't start several costly
 * queries at once.
 */
export function useRefreshOnChange(reload: () => void, active = true, types?: string[]) {
  const changes = useContext(WorldChangesContext)
  const stale = useRef(false)
  const latest = useRef({ reload, active, types })

  useEffect(() => {
    latest.current = { reload, active, types }
    if (active && stale.current) {
      stale.current = false
      reload()
    }
  })

  useEffect(
    () =>
      changes?.subscribe((typePath) => {
        const { reload: run, active: visible, types: watched } = latest.current
        if (typePath !== ANY_TYPE && watched && !watched.includes(typePath)) {
          return
        }
        if (visible) {
          run()
        } else {
          stale.current = true
        }
      }),
    [changes],
  )
}
