import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'

/** In the order the header shows them, which the number keys follow: Home is 0, then 1 to 8. */
export const TABS = ['home', 'entities', 'resources', 'query', 'types', 'systems', 'events', 'messages', 'visualize'] as const

export type Tab = (typeof TABS)[number]

/** What a tab has open, such as `{ entity: '37v0' }`. */
export type TabParams = Record<string, string>

/** The open tab, and what each tab has open, so switching back finds it as it was. */
export type Route = { tab: Tab; params: Partial<Record<Tab, TabParams>> }

const DEFAULT_TAB: Tab = 'home'

function isTab(value: string): value is Tab {
  return (TABS as readonly string[]).includes(value)
}

/** Reads a hash like `#/entities?entity=37v0`. Anything unknown opens Home. */
export function parseHash(hash: string): { tab: Tab; params: TabParams } {
  const text = hash.replace(/^#\/?/, '')
  const split = text.indexOf('?')
  const path = split === -1 ? text : text.slice(0, split)
  const search = split === -1 ? '' : text.slice(split + 1)
  const params = Object.fromEntries(new URLSearchParams(search))
  // The Map tab became Visualize, and its Data flow mode became the Systems tab, so old
  // links and bookmarks still open what they named.
  if (path === 'map') {
    const { mode, ...rest } = params
    return mode === 'dataflow' ? { tab: 'systems', params: rest } : { tab: 'visualize', params }
  }
  return { tab: isTab(path) ? path : DEFAULT_TAB, params }
}

export function formatHash(tab: Tab, params: TabParams = {}) {
  const search = new URLSearchParams(params).toString()
  return `#/${tab}${search ? `?${search}` : ''}`
}

/** Kept in each history entry, so Back restores every tab, not just the one in the hash. */
type HistoryState = { periscope: Route['params'] }

function readLocation(): Route {
  const { tab, params } = parseHash(window.location.hash)
  const saved = (window.history.state as HistoryState | null)?.periscope ?? {}
  return { tab, params: { ...saved, [tab]: params } }
}

function writeLocation(route: Route, replace: boolean) {
  const state: HistoryState = { periscope: route.params }
  const hash = formatHash(route.tab, route.params[route.tab])
  if (replace) {
    window.history.replaceState(state, '', hash)
  } else {
    window.history.pushState(state, '', hash)
  }
}

type Options = { replace?: boolean }

type RouteContext = {
  route: Route
  /** Opens a tab, and sets what it has open if `params` is given. */
  go: (tab: Tab, params?: TabParams, options?: Options) => void
  /** Sets one thing a tab has open, or clears it with undefined, without switching to it. */
  setParam: (tab: Tab, key: string, value: string | undefined, options?: Options) => void
}

const Context = createContext<RouteContext | undefined>(undefined)

/**
 * Keeps the open tab and what each tab shows in the URL, so a reload, Back and a
 * bookmark all come back to the same place. Changes push a history entry unless
 * `replace` is set.
 */
export function RouteProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState(readLocation)
  // Several changes can land before a render, so each builds on the last.
  const latest = useRef(route)

  useEffect(() => {
    // Tidies the starting hash and records every tab in it, so Back can return here.
    writeLocation(latest.current, true)
    const handlePop = () => {
      latest.current = readLocation()
      setRoute(latest.current)
    }
    window.addEventListener('popstate', handlePop)
    return () => {
      window.removeEventListener('popstate', handlePop)
      // Leaving the workspace, as on Disconnect, takes the hash with it.
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  // Only read `latest`, so they never change, and lists built from them needn't rebuild.
  const actions = useMemo(() => {
    function navigate(next: Route, options: Options = {}) {
      const current = latest.current
      const unchanged =
        next.tab === current.tab &&
        formatHash(next.tab, next.params[next.tab]) === formatHash(current.tab, current.params[current.tab])
      latest.current = next
      setRoute(next)
      // A change that leaves the hash alone, such as one to a hidden tab, isn't worth a Back step.
      writeLocation(next, options.replace ?? unchanged)
    }

    return {
      go: (tab, params, options) => {
        const current = latest.current
        navigate({ tab, params: params ? { ...current.params, [tab]: params } : current.params }, options)
      },
      setParam: (tab, key, param, options) => {
        const current = latest.current
        const params = { ...current.params[tab] }
        if (param === undefined) {
          delete params[key]
        } else {
          params[key] = param
        }
        navigate({ ...current, params: { ...current.params, [tab]: params } }, options)
      },
    } satisfies Omit<RouteContext, 'route'>
  }, [])

  return <Context.Provider value={{ route, ...actions }}>{children}</Context.Provider>
}

export function useRoute() {
  const context = useContext(Context)
  if (!context) {
    throw new Error('useRoute needs a RouteProvider')
  }
  return context
}

/** One thing a tab has open, kept in the URL, such as the selected entity. */
export function useRouteParam(tab: Tab, key: string) {
  const { route, setParam } = useRoute()
  const value = route.params[tab]?.[key]
  const set = (next: string | undefined, options?: Options) => setParam(tab, key, next, options)
  return [value, set] as const
}
