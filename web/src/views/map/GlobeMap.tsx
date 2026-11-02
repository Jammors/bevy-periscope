import 'maplibre-gl/dist/maplibre-gl.css'
import { type GeoJSONSource, Map as MapLibre, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Connection, EntityId } from '@/brp/world'
import { Console } from '@/components/Console'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useLoad } from '@/lib/useLoad'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { pickGeoSource, plotBounds, plotEntities } from '@/map/geo'
import { ENTITY_LAYER, ENTITY_SOURCE, globeStyle, SELECTED_LAYER, selectedFilter } from '@/map/globeStyle'
import {
  detectSources,
  loadGlobeSource,
  type PositionSource,
  saveGlobeSource,
  sourceKey,
  sourceLabel,
} from '@/map/positionSource'
import { listSpatial } from '@/map/spatial'
import { Inspector } from '@/views/Inspector'

const MAP_HEIGHT = 720
const FIT_PADDING = 48
/** Keeps a few close points from zooming in past the bundled outlines' detail. */
const MAX_FIT_ZOOM = 5
/** How far from a click, in pixels, still counts as clicking a point. */
const CLICK_RADIUS = 10

setWorkerUrl(workerUrl)

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

export function GlobeMap({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  const detect = useCallback(() => detectSources(client), [client])
  const detected = useLoad(detect)
  const [chosen, setChosen] = useState(() => loadGlobeSource(connection.url))
  const detecting = detected.status === 'loading' && !detected.data
  const source = chosen ?? (detecting ? undefined : pickGeoSource(detected.data ?? []))
  const load = useCallback(
    () => (source ? listSpatial(client, source) : Promise.resolve(undefined)),
    [client, source],
  )
  const spatial = useLoad(load)
  useRefreshOnChange(spatial.reload, active, source && [source.component])
  const [swapped, setSwapped] = useState(false)
  const [selected, setSelected] = useState<EntityId>()
  const [map, setMap] = useState<MapLibre>()
  const [mapError, setMapError] = useState<string>()
  const container = useRef<HTMLDivElement>(null)

  const plot = useMemo(
    () => plotEntities(spatial.data?.entities ?? [], swapped),
    [spatial.data, swapped],
  )
  const plotted = useRef(plot)
  const framed = useRef<string>(undefined)
  const framing = source && `${sourceKey(source)}|${swapped}`

  const fit = useCallback(() => {
    const bounds = plotBounds(plotted.current.entities)
    if (!map || !bounds) {
      return
    }
    const [[west, south], [east, north]] = bounds
    if (west === east && south === north) {
      // MapLibre can't fit bounds with no size, and silently ignores them.
      map.jumpTo({ center: [west, south], zoom: MAX_FIT_ZOOM })
    } else {
      map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: MAX_FIT_ZOOM, duration: 0 })
    }
  }, [map])

  useEffect(() => {
    const element = container.current
    if (!element) {
      return
    }
    let created: MapLibre
    try {
      created = new MapLibre({
        container: element,
        style: globeStyle(element),
        center: [0, 20],
        zoom: 1,
        attributionControl: { compact: true },
      })
    } catch (caught) {
      // Runs after a render that has no map, so there's nothing to cascade from.
      queueMicrotask(() => setMapError(String(caught)))
      return
    }
    created.on('load', () => setMap(created))
    created.on('click', ({ point: { x, y } }) => {
      const [hit] = created.queryRenderedFeatures(
        [
          [x - CLICK_RADIUS, y - CLICK_RADIUS],
          [x + CLICK_RADIUS, y + CLICK_RADIUS],
        ],
        { layers: [ENTITY_LAYER] },
      )
      const entity = hit && plotted.current.entities[hit.properties.index as number]
      setSelected(entity?.id)
    })
    // MapLibre only follows the window, and tabs resize this without touching it.
    const observer = new ResizeObserver(() => created.resize())
    observer.observe(element)
    return () => {
      observer.disconnect()
      setMap(undefined)
      created.remove()
    }
  }, [])

  useEffect(() => {
    plotted.current = plot
    map?.getSource<GeoJSONSource>(ENTITY_SOURCE)?.setData(plot.collection)
    if (plot.entities.length > 0 && framed.current !== framing) {
      framed.current = framing
      fit()
    }
  }, [fit, framing, map, plot])

  const selectedKey = selected === undefined ? undefined : String(selected)
  useEffect(() => {
    map?.setFilter(SELECTED_LAYER, selectedFilter(selectedKey))
  }, [map, selectedKey])

  function chooseSource(next: PositionSource) {
    setChosen(next)
    saveGlobeSource(connection.url, next)
    setSelected(undefined)
  }

  if (spatial.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {spatial.error}
      </p>
    )
  }

  const sources = [...(source ? [source] : []), ...(detected.data ?? [])].filter(
    (option, i, all) => all.findIndex((other) => sourceKey(other) === sourceKey(option)) === i,
  )
  const count = plot.entities.length

  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {spatial.data ? `${count} entities on the globe` : 'Loading…'}
          </p>
          <div className="flex items-center gap-2">
            <Checkbox
              id="globe-swap"
              checked={swapped}
              onCheckedChange={(checked) => {
                setSwapped(checked)
                setSelected(undefined)
              }}
            />
            <Label htmlFor="globe-swap">Swap lat and lng</Label>
          </div>
          <NativeSelect
            aria-label="Coordinates from"
            value={source ? sourceKey(source) : ''}
            onChange={(event) => {
              const [component, path] = event.target.value.split('|')
              chooseSource({ component, path })
            }}
          >
            {sources.map((option) => (
              <NativeSelectOption key={sourceKey(option)} value={sourceKey(option)}>
                {sourceLabel(registry, option)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button variant="outline" size="sm" onClick={fit}>
            Fit
          </Button>
          <Button variant="outline" size="sm" onClick={spatial.reload}>
            Refresh
          </Button>
        </>
      }
      aside={
        selected === undefined ? (
          <p className="p-5 text-sm text-text-secondary">Click a point to inspect it.</p>
        ) : (
          <Inspector
            active={active}
            connection={connection}
            entity={selected}
            onDespawned={() => setSelected(undefined)}
          />
        )
      }
      stats={[
        { label: 'Plotted', value: count },
        {
          label: 'Not plotted',
          value: plot.skipped,
          note: plot.skipped > 0 ? 'outside valid coordinates' : undefined,
          alert: plot.skipped > 0,
        },
        {
          label: 'Load time',
          value: spatial.data ? `${Math.round(spatial.data.durationMs)}ms` : '–',
          note: 'can pause the app',
          alert: true,
        },
      ]}
    >
      <div className="relative overflow-hidden" style={{ height: MAP_HEIGHT }}>
        <div
          ref={container}
          data-testid="globe"
          data-ready={map !== undefined}
          className="h-full w-full bg-background"
        />
        {mapError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-card p-6 text-center">
            <p className="font-semibold">Can't show the globe</p>
            <p role="alert" className="max-w-md text-sm text-text-secondary">
              It needs WebGL, which this browser refused. The Spatial view still works.
            </p>
          </div>
        )}
        {spatial.data && source && count === 0 && !mapError && (
          <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center px-6">
            <div className="rounded-md bg-card/90 p-3 text-center">
              <p className="font-semibold">No coordinates found</p>
              <p className="max-w-md text-sm text-text-secondary">
                Nothing in {sourceLabel(registry, source)} is a valid longitude and latitude. Pick
                another source above, or swap lat and lng.
              </p>
            </div>
          </div>
        )}
      </div>
    </Console>
  )
}
