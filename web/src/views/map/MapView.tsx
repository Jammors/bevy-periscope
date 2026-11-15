import { lazy, Suspense, useState } from 'react'
import type { Connection } from '@/brp/world'
import { Button } from '@/components/ui/button'
import { useRouteParam } from '@/lib/route'
import { ArchetypeMapView } from '@/views/map/ArchetypeMapView'
import { DataFlowMap } from '@/views/map/DataFlowMap'
import { HierarchyMap } from '@/views/map/HierarchyMap'
import { SpatialMap } from '@/views/map/SpatialMap'

// MapLibre and its world outlines are large, so they only load if this mode is opened.
const GlobeMap = lazy(() =>
  import('@/views/map/GlobeMap').then(({ GlobeMap }) => ({ default: GlobeMap })),
)

export const MODES = [
  { id: 'hierarchy', label: 'Hierarchy', View: HierarchyMap },
  { id: 'archetypes', label: 'Archetypes', View: ArchetypeMapView },
  { id: 'spatial', label: 'Spatial', View: SpatialMap },
  { id: 'globe', label: 'Globe', View: GlobeMap },
  { id: 'dataflow', label: 'Data flow', View: DataFlowMap, requires: 'schedule.graph' },
]

type MapViewProps = { connection: Connection; active: boolean }

/** Each mode loads the first time it is opened, because some are costly on big worlds. */
export function MapView({ connection, active }: MapViewProps) {
  // In the URL, so a reload or a link opens the same view.
  const [param, setMode] = useRouteParam('map', 'mode')
  const [opened, setOpened] = useState<string[]>([])
  const modes = MODES.filter(({ requires }) => !requires || connection.methods.has(requires))
  const mode = modes.find(({ id }) => id === param)?.id ?? 'hierarchy'
  if (active && !opened.includes(mode)) {
    setOpened([...opened, mode])
  }

  const switcher = (
    <div role="group" aria-label="Map view" className="flex flex-wrap gap-1">
      {modes.map(({ id, label }) => (
        <Button
          key={id}
          size="sm"
          variant="ghost"
          aria-pressed={id === mode}
          // Selected like the active tab above, so it stands apart from a hover.
          className="aria-pressed:bg-accent aria-pressed:text-foreground"
          onClick={() => setMode(id)}
        >
          {label}
        </Button>
      ))}
    </div>
  )

  return modes.filter(({ id }) => opened.includes(id)).map(({ id, View }) => (
    <div key={id} hidden={id !== mode}>
      <Suspense fallback={<p className="text-sm text-text-secondary">Loading…</p>}>
        <View connection={connection} switcher={switcher} active={active && id === mode} />
      </Suspense>
    </div>
  ))
}
