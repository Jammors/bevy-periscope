import { createContext, type ReactNode, useContext, useState } from 'react'
import { parseJson, stringifyJson } from '@/brp/json'
import type { EntityId } from '@/brp/world'

/** A value pinned to the Watch panel, which keeps it live on every tab. */
export type WatchItem =
  | { kind: 'entity'; entity: EntityId; label: string }
  | { kind: 'component'; entity: EntityId; component: string; label: string }
  | { kind: 'resource'; resource: string; label: string }

export function watchKey(item: WatchItem) {
  switch (item.kind) {
    case 'entity':
      return `entity:${String(item.entity)}`
    case 'component':
      return `component:${String(item.entity)}:${item.component}`
    case 'resource':
      return `resource:${item.resource}`
  }
}

// Per app, since another app's entities and resources won't match.
const storageKey = (url: string) => `periscope-watch:${url}`

function isWatchItem(value: unknown): value is WatchItem {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const item = value as Record<string, unknown>
  if (typeof item.label !== 'string') {
    return false
  }
  if (item.kind === 'resource') {
    return typeof item.resource === 'string'
  }
  const hasEntity = typeof item.entity === 'number' || typeof item.entity === 'bigint'
  if (item.kind === 'entity') {
    return hasEntity
  }
  return item.kind === 'component' && typeof item.component === 'string' && hasEntity
}

/**
 * The pins saved for an app. After the app restarts, a pinned entity may be gone
 * or have a new ID, and the Watch panel then shows that it can't be read.
 */
export function loadWatched(url: string, storage?: Pick<Storage, 'getItem'>): WatchItem[] {
  try {
    const saved = (storage ?? localStorage).getItem(storageKey(url))
    const items = saved ? parseJson(saved) : []
    return Array.isArray(items) ? items.filter(isWatchItem) : []
  } catch {
    return []
  }
}

export function saveWatched(url: string, items: WatchItem[], storage?: Pick<Storage, 'setItem'>) {
  try {
    // stringifyJson keeps entity IDs above 2^53, which plain JSON can't.
    ;(storage ?? localStorage).setItem(storageKey(url), stringifyJson(items))
  } catch {
    // Without storage, pins last until the page closes.
  }
}

type WatchList = {
  items: WatchItem[]
  isWatched: (item: WatchItem) => boolean
  toggle: (item: WatchItem) => void
  remove: (key: string) => void
  clear: () => void
}

const WatchListContext = createContext<WatchList | undefined>(undefined)

/**
 * Holds the pinned values for the whole workspace, so they outlive the tab they
 * came from, and saves them for `url`, so they outlive a reload.
 */
export function WatchListProvider({ url, children }: { url: string; children: ReactNode }) {
  const [items, setStoredItems] = useState(() => loadWatched(url))
  const setItems = (next: WatchItem[]) => {
    setStoredItems(next)
    saveWatched(url, next)
  }
  const has = (key: string) => items.some((item) => watchKey(item) === key)
  const remove = (key: string) => setItems(items.filter((item) => watchKey(item) !== key))

  const value: WatchList = {
    items,
    isWatched: (item) => has(watchKey(item)),
    toggle: (item) => (has(watchKey(item)) ? remove(watchKey(item)) : setItems([...items, item])),
    remove,
    clear: () => setItems([]),
  }
  return <WatchListContext.Provider value={value}>{children}</WatchListContext.Provider>
}

export function useWatchList() {
  const list = useContext(WatchListContext)
  if (!list) {
    throw new Error('useWatchList needs a WatchListProvider')
  }
  return list
}
