import { useMemo } from 'react'
import { useRouteParam } from '@/lib/route'
import { type EntityFilter, formatTypeList, parseTypeList } from '@/map/spatial'
import type { Registry } from '@/schema/registry'

/**
 * The Spatial and Globe views' shared filter, kept in the URL so a link shows the same points.
 * Types this app doesn't have are dropped, since BRP fails the whole query over one.
 */
export function useEntityFilter(registry: Registry) {
  const [withParam, setWith] = useRouteParam('visualize', 'with')
  const [withoutParam, setWithout] = useRouteParam('visualize', 'without')
  const filter = useMemo(
    () => ({
      with: parseTypeList(withParam).filter((path) => registry[path]),
      without: parseTypeList(withoutParam).filter((path) => registry[path]),
    }),
    [registry, withParam, withoutParam],
  )

  function setFilter(next: EntityFilter) {
    setWith(formatTypeList(next.with))
    // Replaces the entry the line above pushed, so one change is one step back.
    setWithout(formatTypeList(next.without), { replace: true })
  }

  return [filter, setFilter] as const
}
