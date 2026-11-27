import { useCallback, useEffect, useRef, useState } from 'react'
import type { Connection } from '@/brp/world'
import { AUTO_TYPE_LIMIT, listEntityTypes, type TypeMap } from '@/map/spatial'

type Loaded = { component: string; types?: TypeMap; error?: string }

/** Works out each entity's type for colouring. A large world waits for `load` to be called. */
export function useEntityTypes(
  { client, registry }: Connection,
  component: string | undefined,
  count: number,
) {
  const [loaded, setLoaded] = useState<Loaded>()
  // Only the latest load is kept, so a slow one for a component no longer chosen can't win.
  const latest = useRef(0)

  const load = useCallback(async () => {
    if (component === undefined) {
      return
    }
    const request = ++latest.current
    let next: Loaded
    try {
      next = { component, types: await listEntityTypes(client, registry, component) }
    } catch (caught) {
      next = { component, error: caught instanceof Error ? caught.message : String(caught) }
    }
    if (request === latest.current) {
      setLoaded(next)
    }
  }, [client, component, registry])

  useEffect(() => {
    if (count > 0 && count <= AUTO_TYPE_LIMIT) {
      void load()
    }
  }, [count, load])

  const current = loaded?.component === component ? loaded : undefined
  return { types: current?.types, error: current?.error, load }
}
