import { useCallback, useEffect, useState } from 'react'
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

  const load = useCallback(async () => {
    if (component === undefined) {
      return
    }
    try {
      setLoaded({ component, types: await listEntityTypes(client, registry, component) })
    } catch (caught) {
      setLoaded({ component, error: caught instanceof Error ? caught.message : String(caught) })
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
