import { createContext, type ReactNode, useContext, useState } from 'react'
import { parseJson, stringifyJson } from '@/brp/json'
import { decodeQuery, encodeQuery, type Query } from '@/query/model'

export type SavedQuery = { name: string; query: Query }

// Per app, like pins, since another app's components won't match.
const storageKey = (url: string) => `periscope-queries:${url}`

/** The queries saved for an app. Anything that no longer reads as a query is dropped. */
export function loadSavedQueries(url: string, storage?: Pick<Storage, 'getItem'>): SavedQuery[] {
  try {
    const saved = (storage ?? localStorage).getItem(storageKey(url))
    const items = saved ? parseJson(saved) : []
    if (!Array.isArray(items)) {
      return []
    }
    return items.flatMap((item: { name?: unknown; query?: unknown }) => {
      const query = typeof item?.query === 'string' ? decodeQuery(item.query) : undefined
      return typeof item?.name === 'string' && query ? [{ name: item.name, query }] : []
    })
  } catch {
    return []
  }
}

export function saveQueries(url: string, items: SavedQuery[], storage?: Pick<Storage, 'setItem'>) {
  try {
    const stored = items.map(({ name, query }) => ({ name, query: encodeQuery(query) }))
    ;(storage ?? localStorage).setItem(storageKey(url), stringifyJson(stored))
  } catch {
    // Without storage, saved queries last until the page closes.
  }
}

type SavedQueries = {
  items: SavedQuery[]
  /** The name a query is saved under, if it is. */
  nameOf: (query: Query) => string | undefined
  /** Saves a query, replacing any saved under the same name. */
  save: (name: string, query: Query) => void
  remove: (name: string) => void
}

const SavedQueriesContext = createContext<SavedQueries | undefined>(undefined)

/** Holds the saved queries for the workspace, so the Query tab and the palette share them. */
export function SavedQueriesProvider({ url, children }: { url: string; children: ReactNode }) {
  const [items, setStoredItems] = useState(() => loadSavedQueries(url))
  const setItems = (next: SavedQuery[]) => {
    setStoredItems(next)
    saveQueries(url, next)
  }

  const value: SavedQueries = {
    items,
    nameOf: (query) => items.find((item) => encodeQuery(item.query) === encodeQuery(query))?.name,
    save: (name, query) => {
      const others = items.filter((item) => item.name !== name)
      setItems([...others, { name, query }].toSorted((a, b) => a.name.localeCompare(b.name)))
    },
    remove: (name) => setItems(items.filter((item) => item.name !== name)),
  }
  return <SavedQueriesContext.Provider value={value}>{children}</SavedQueriesContext.Provider>
}

export function useSavedQueries() {
  const saved = useContext(SavedQueriesContext)
  if (!saved) {
    throw new Error('useSavedQueries needs a SavedQueriesProvider')
  }
  return saved
}
