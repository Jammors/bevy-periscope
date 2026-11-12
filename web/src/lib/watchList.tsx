import { createContext, type ReactNode, useContext, useState } from 'react'
import type { EntityId } from '@/brp/world'

/** A value pinned to the Watch panel, which keeps it live on every tab. */
export type WatchItem =
  | { kind: 'component'; entity: EntityId; component: string; label: string }
  | { kind: 'resource'; resource: string; label: string }

export function watchKey(item: WatchItem) {
  return item.kind === 'component'
    ? `component:${String(item.entity)}:${item.component}`
    : `resource:${item.resource}`
}

type WatchList = {
  items: WatchItem[]
  isWatched: (item: WatchItem) => boolean
  toggle: (item: WatchItem) => void
  remove: (key: string) => void
  clear: () => void
}

const WatchListContext = createContext<WatchList | undefined>(undefined)

/** Holds the pinned values for the whole workspace, so they outlive the tab they came from. */
export function WatchListProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<WatchItem[]>([])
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
