import { lazy, Suspense, useState } from 'react'
import type { Connection } from '@/brp/world'
import { Console, CONSOLE_BODY } from '@/components/Console'
import { Segmented } from '@/components/Segmented'
import { FullscreenProvider } from '@/lib/fullscreen'
import { useRouteParam } from '@/lib/route'
import { ArchetypeMapView } from '@/views/map/ArchetypeMapView'
import { HierarchyMap } from '@/views/map/HierarchyMap'
import { SpatialMap } from '@/views/map/SpatialMap'
import { LoadingPanel } from '@/components/Loading'

// MapLibre and its world outlines are large, so they only load if this mode is opened.
const GlobeMap = lazy(() =>
  import('@/views/map/GlobeMap').then(({ GlobeMap }) => ({ default: GlobeMap })),
)

export const MODES = [
  { id: 'hierarchy', label: 'Hierarchy', View: HierarchyMap },
  { id: 'archetypes', label: 'Archetypes', View: ArchetypeMapView },
  { id: 'spatial', label: 'Spatial', View: SpatialMap },
  { id: 'globe', label: 'Globe', View: GlobeMap },
]

type VisualizeViewProps = { connection: Connection; active: boolean }

/**
 * Pictures of the world's entities: as a tree, by archetype, and by position. Each loads the
 * first time it's opened, because some are costly on big worlds.
 */
export function VisualizeView({ connection, active }: VisualizeViewProps) {
  // In the URL, so a reload or a link opens the same view.
  const [param, setMode] = useRouteParam('visualize', 'mode')
  const [opened, setOpened] = useState<string[]>([])
  const mode = MODES.find(({ id }) => id === param)?.id ?? 'hierarchy'
  if (active && !opened.includes(mode)) {
    setOpened([...opened, mode])
  }

  const switcher = (
    <Segmented
      label="Visualize as"
      size="sm"
      value={mode}
      options={MODES.map(({ id, label }) => ({ value: id, label }))}
      onChange={setMode}
      // Unframed, since it heads the view like a second row of tabs.
      className="flex-wrap gap-1 border-0 p-0"
    />
  )

  // One for every view, so switching views keeps the screen filled.
  return (
    <FullscreenProvider active={active}>
      {MODES.filter(({ id }) => opened.includes(id)).map(({ id, View }) => (
        <div key={id} hidden={id !== mode}>
          {/* A card like the views', so it keeps the switcher and fills the screen when they do. */}
          <Suspense
            fallback={
              <Console header={switcher}>
                <LoadingPanel className={CONSOLE_BODY} />
              </Console>
            }
          >
            <View connection={connection} switcher={switcher} active={active && id === mode} />
          </Suspense>
        </div>
      ))}
    </FullscreenProvider>
  )
}
