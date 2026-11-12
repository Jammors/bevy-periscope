import 'maplibre-gl/dist/maplibre-gl.css'
import { type GeoJSONSource, Map as MapLibre, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Connection, EntityId } from '@/brp/world'
import { Console } from '@/components/Console'
import { LiveToggle } from '@/components/LiveToggle'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { type Theme, useTheme } from '@/lib/theme'
import { LIVE_MS, useLive } from '@/lib/useLive'
import { useLoad } from '@/lib/useLoad'
import { usePulse } from '@/lib/usePulse'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { nodeColor, PULSE_LIMIT, RING_GROWTH, RING_START } from '@/map/drawSpatial'
import { pickGeoSource, plotBounds, plotEntities, type PlottedEntity } from '@/map/geo'
import {
  applyTheme,
  ENTITY_LAYER,
  ENTITY_SOURCE,
  globeStyle,
  LINK_LAYER,
  LINK_SOURCE,
  PULSE_LAYER,
  SELECTED_LAYER,
  selectedFilter,
} from '@/map/globeStyle'
import {
  detectSources,
  loadGlobeSource,
  type PositionSource,
  saveGlobeSource,
  sourceKey,
  sourceLabel,
} from '@/map/positionSource'
import { listSpatial, type SpatialEntity } from '@/map/spatial'
import { useEntityTypes } from '@/map/useEntityTypes'
import { Inspector } from '@/views/Inspector'
import {
  CustomSourceForm,
  EntitySearch,
  MapTooltip,
  SourceSelect,
  TypeLegend,
} from '@/views/map/mapControls'

const MAP_HEIGHT = 720
const FIT_PADDING = 48
/** Keeps a few close points from zooming in past the bundled outlines' detail. */
const MAX_FIT_ZOOM = 5
/** How close to a point, in pixels, still counts as being on it. */
const HIT_RADIUS = 10
/** Flying to a search result zooms in at least this far. */
const FOCUS_ZOOM = 4
const FLY_MS = 800
// MapLibre can't read CSS variables, so each distinct colour is resolved once per theme.
const RESOLVED: Record<Theme, Map<string, string>> = { day: new Map(), night: new Map() }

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
  const [hover, setHover] = useState<string>()
  const [showLinks, setShowLinks] = useState(true)
  const [customOpen, setCustomOpen] = useState(false)
  const [width, setWidth] = useState(0)
  const [map, setMap] = useState<MapLibre>()
  const [mapError, setMapError] = useState<string>()
  const theme = useTheme()
  const container = useRef<HTMLDivElement>(null)

  const total = spatial.data?.entities.length ?? 0
  const { types, error: typesError, load: loadTypes } = useEntityTypes(
    connection,
    source?.component,
    total,
  )
  const plot = useMemo(() => {
    const colors = RESOLVED[theme]
    const resolve = (name: string) => {
      if (!colors.has(name)) {
        const style = getComputedStyle(document.documentElement)
        colors.set(name, style.getPropertyValue(name).trim())
      }
      return colors.get(name) ?? ''
    }
    return plotEntities(spatial.data?.entities ?? [], swapped, (key) =>
      resolve(nodeColor(types, key)),
    )
  }, [spatial.data, swapped, types, theme])
  const plotted = useRef(plot)
  const framed = useRef<string>(undefined)
  const framing = source && `${sourceKey(source)}|${swapped}`

  const live = useLive({
    count: total,
    loadMs: spatial.data?.durationMs,
    running: active && spatial.status === 'ready',
    onTick: spatial.reload,
  })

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
    const entityAt = ({ x, y }: { x: number; y: number }): PlottedEntity | undefined => {
      const [hit] = created.queryRenderedFeatures(
        [
          [x - HIT_RADIUS, y - HIT_RADIUS],
          [x + HIT_RADIUS, y + HIT_RADIUS],
        ],
        { layers: [ENTITY_LAYER] },
      )
      return hit && plotted.current.entities[hit.properties.index as number]
    }
    created.on('click', ({ point }) => setSelected(entityAt(point)?.id))
    created.on('mousemove', ({ point }) => {
      const entity = entityAt(point)
      created.getCanvas().style.cursor = entity ? 'pointer' : ''
      setHover(entity?.key)
    })
    created.on('mouseout', () => setHover(undefined))
    // MapLibre only follows the window, and tabs resize this without touching it.
    const observer = new ResizeObserver(() => {
      created.resize()
      setWidth(element.clientWidth)
    })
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
    map?.getSource<GeoJSONSource>(LINK_SOURCE)?.setData(plot.links)
    if (plot.entities.length > 0 && framed.current !== framing) {
      framed.current = framing
      fit()
    }
  }, [fit, framing, map, plot])

  const selectedKey = selected === undefined ? undefined : String(selected)
  const everyNodePulses = plot.entities.length <= PULSE_LIMIT
  useEffect(() => {
    map?.setFilter(SELECTED_LAYER, selectedFilter(selectedKey))
    map?.setFilter(PULSE_LAYER, everyNodePulses ? null : selectedFilter(selectedKey))
    map?.setPaintProperty(PULSE_LAYER, 'circle-stroke-color', [
      'case',
      selectedFilter(selectedKey),
      getComputedStyle(map.getContainer()).getPropertyValue('--primary').trim(),
      ['get', 'color'],
    ])
  }, [everyNodePulses, map, selectedKey, theme])

  useEffect(() => {
    if (map) {
      applyTheme(map)
    }
  }, [map, theme])

  useEffect(() => {
    map?.setLayoutProperty(LINK_LAYER, 'visibility', showLinks ? 'visible' : 'none')
  }, [map, showLinks])

  usePulse(active && map !== undefined, ({ spread, opacity }) => {
    map?.setPaintProperty(PULSE_LAYER, 'circle-radius', RING_START + spread * RING_GROWTH)
    map?.setPaintProperty(PULSE_LAYER, 'circle-stroke-opacity', opacity)
  })

  function chooseSource(next: PositionSource) {
    setChosen(next)
    saveGlobeSource(connection.url, next)
    setSelected(undefined)
    setCustomOpen(false)
  }

  function focusOn({ key }: SpatialEntity) {
    const entity = plot.entities.find((candidate) => candidate.key === key)
    if (entity && map) {
      const zoom = Math.max(map.getZoom(), FOCUS_ZOOM)
      map.flyTo({ center: entity.lngLat, zoom, duration: FLY_MS })
      setSelected(entity.id)
    }
  }

  if (spatial.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {spatial.error}
      </p>
    )
  }

  const count = plot.entities.length
  const hovered = hover === undefined ? undefined : plot.entities.find(({ key }) => key === hover)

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
          <div className="flex items-center gap-2">
            <Checkbox
              id="globe-links"
              checked={showLinks}
              onCheckedChange={(checked) => setShowLinks(checked)}
            />
            <Label htmlFor="globe-links">Parent links</Label>
          </div>
          <SourceSelect
            connection={connection}
            label="Coordinates from"
            value={source}
            options={[...(source ? [source] : []), ...(detected.data ?? [])]}
            customOpen={customOpen}
            onChoose={chooseSource}
            onCustom={() => setCustomOpen(true)}
          />
          <LiveToggle
            live={live.intervalMs > 0}
            running={active}
            onChange={(on) => live.choose(on ? LIVE_MS : 0)}
          />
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
          note: live.slowed ? 'live slowed to protect the app' : 'can pause the app',
          alert: true,
        },
      ]}
    >
      {customOpen && <CustomSourceForm connection={connection} onUse={chooseSource} />}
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
          <div className="pointer-events-none absolute inset-x-0 top-18 flex justify-center px-6">
            <div className="rounded-md bg-card/90 p-3 text-center">
              <p className="font-semibold">No coordinates found</p>
              <p className="max-w-md text-sm text-text-secondary">
                Nothing in {sourceLabel(registry, source)} is a valid longitude and latitude. Pick
                another source above, or swap lat and lng.
              </p>
            </div>
          </div>
        )}
        <EntitySearch entities={plot.entities} onPick={focusOn} active={active} />
        <TypeLegend types={types} error={typesError} count={total} onLoad={loadTypes} />
        {hovered && map && (
          <MapTooltip
            at={map.project(hovered.lngLat)}
            mapWidth={width}
            name={hovered.name}
            id={hovered.id}
            type={types?.labels.get(hovered.key)}
          />
        )}
      </div>
    </Console>
  )
}
