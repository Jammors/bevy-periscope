import { useCallback, useEffect, useRef, useState } from 'react'
import type { Connection } from '@/brp/world'
import {
  AUTO_TYPE_LIMIT,
  type EntityFilter,
  listEntityTypes,
  NO_FILTER,
  type SpatialEntity,
  type TypeMap,
} from '@/map/spatial'

type Loaded = { component: string; types?: TypeMap; error?: string }

/** Works out each entity's type for colouring. A large world waits for `load` to be called. */
export function useEntityTypes(
  { client, registry }: Connection,
  component: string | undefined,
  count: number,
  filter: EntityFilter = NO_FILTER,
  /** The entities the view plotted, so the legend needn't read them again. */
  plotted?: SpatialEntity[],
  /**
   * How many entities the type queries can match, when more than were plotted. They read
   * the whole world, and if its size has changed a lot, it's sampled again to plan them.
   */
  matching = count,
) {
  const [loaded, setLoaded] = useState<Loaded>()
  // Read when a load starts. A live update replaces the list every second, and that alone
  // shouldn't load the types again.
  const plottedRef = useRef(plotted)
  useEffect(() => {
    plottedRef.current = plotted
  })
  // Only the latest load is kept, so a slow one for a component no longer chosen can't win.
  const latest = useRef(0)

  const load = useCallback(async () => {
    if (component === undefined) {
      return
    }
    const request = ++latest.current
    let next: Loaded
    try {
      const ids = plottedRef.current?.map(({ id }) => id)
      next = { component, types: await listEntityTypes(client, registry, component, filter, Math.max(count, matching), ids) }
    } catch (caught) {
      next = { component, error: caught instanceof Error ? caught.message : String(caught) }
    }
    if (request === latest.current) {
      setLoaded(next)
    }
  }, [client, component, registry, filter, count, matching])

  useEffect(() => {
    if (count > 0 && count <= AUTO_TYPE_LIMIT) {
      void load()
    }
  }, [count, load])

  const current = loaded?.component === component ? loaded : undefined
  return { types: current?.types, error: current?.error, load }
}
