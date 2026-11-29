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
import {
  distanceKm,
  formatDistance,
  type LngLat,
  measureLine,
  pickGeoSource,
  plotEntities,
  plotFrame,
  type PlottedEntity,
} from '@/map/geo'
import {
  applyTheme,
  CLUSTER_SOURCE,
  detailedStyle,
  loadDetailedStyle,
  DISPLAY_LAYERS,
  type GlobeDisplay,
  HIT_LAYERS,
  MEASURE_SOURCE,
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
import { emptyReason, hiddenMessage, listSpatial, type SpatialEntity, toggled, withoutHidden } from '@/map/spatial'
import { useEntityFilter } from '@/map/useEntityFilter'
import { useEntityTypes } from '@/map/useEntityTypes'
import { cn } from '@/lib/utils'
import { EntityDetailsSidebar } from '@/views/map/EntityDetails'
import {
  CustomSourceForm,
  EntityFilterBar,
  EntitySearch,
  MapTooltip,
  SourceSelect,
  TypeLegend,
} from '@/views/map/mapControls'
import { LoadingText } from '@/components/Loading'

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
const FOLLOW_MS = 400
/** A little short of a quarter of the way round the Earth, past which a point is round the back. */
const FAR_SIDE_KM = 9500

// How the globe was last shown, which is a convenience, so storage errors don't matter.
const DISPLAY_KEY = 'periscope-globe-display'
const FLAT_KEY = 'periscope-globe-flat'
const DETAILED_KEY = 'periscope-globe-detailed'

function loadSetting(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function saveSetting(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The choice lasts until the page closes.
  }
}

const DISPLAYS: { value: GlobeDisplay; label: string; title: string }[] = [
  { value: 'points', label: 'Points', title: 'Every entity on its own' },
  { value: 'groups', label: 'Groups', title: 'Close entities grouped, with a count. Click a group to zoom in' },
  { value: 'heat', label: 'Heat', title: 'Where entities gather' },
]

/** A group of close entities, placed on screen, for its count label. */
type Group = { id: number; count: number; x: number; y: number }

type SegmentedProps<T extends string> = {
  label: string
  value: T
  options: { value: T; label: string; title?: string }[]
  onChange: (value: T) => void
}

/** A small set of buttons for one choice, like the Yours and Bevy switch on Entities. */
function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md border bg-card/95 p-0.5 shadow-xs">
      {options.map((option) => (
        <Button
          key={option.value}
          variant="ghost"
          size="xs"
          aria-pressed={option.value === value}
          title={option.title}
          className="text-text-secondary aria-pressed:bg-accent aria-pressed:text-foreground"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}

setWorkerUrl(workerUrl)

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

export function GlobeMap({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  const detect = useCallback(() => detectSources(client), [client])
  const detected = useLoad(detect)
  const [chosen, setChosen] = useState(() => loadGlobeSource(connection.url))
  const detecting = detected.status === 'loading' && !detected.data
  const source = chosen ?? (detecting ? undefined : pickGeoSource(detected.data ?? []))
  const [filter, setFilter] = useEntityFilter(registry)
  const load = useCallback(
    () => (source ? listSpatial(client, source, filter) : Promise.resolve(undefined)),
    [client, source, filter],
  )
  const spatial = useLoad(load)
  useRefreshOnChange(
    spatial.reload,
    active,
    source && [source.component, ...filter.with, ...filter.without],
  )
  const [swapped, setSwapped] = useState(false)
  const [selected, setSelected] = useState<EntityId>()
  const [hidden, setHidden] = useState<string[]>([])
  const [hover, setHover] = useState<string>()
  const [showLinks, setShowLinks] = useState(true)
  const [customOpen, setCustomOpen] = useState(false)
  const [width, setWidth] = useState(0)
  const [map, setMap] = useState<MapLibre>()
  const [mapError, setMapError] = useState<string>()
  const [display, setDisplay] = useState<GlobeDisplay>(() => {
    const saved = loadSetting(DISPLAY_KEY)
    return DISPLAYS.some(({ value }) => value === saved) ? (saved as GlobeDisplay) : 'points'
  })
  const [flat, setFlat] = useState(() => loadSetting(FLAT_KEY) === 'true')
  const [detailed, setDetailed] = useState(() => loadSetting(DETAILED_KEY) === 'true')
  const [detailError, setDetailError] = useState<string>()
  // Counts styles loaded, so the data and settings on the map are set again after each.
  const [styleKey, setStyleKey] = useState(0)
  const [following, setFollowing] = useState(false)
  const [measuring, setMeasuring] = useState(false)
  const [measured, setMeasured] = useState<LngLat[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  // Read by the map's own event handlers, which are set up once.
  const current = useRef({ display, measuring, flat })
  useEffect(() => {
    current.current = { display, measuring, flat }
  })
  const theme = useTheme()
  const container = useRef<HTMLDivElement>(null)

  const total = spatial.data?.entities.length ?? 0
  const { types, error: typesError, load: loadTypes } = useEntityTypes(
    connection,
    source?.component,
    total,
    filter,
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
    const shown = withoutHidden(spatial.data?.entities ?? [], types, hidden)
    return {
      ...plotEntities(shown, swapped, (key) => resolve(nodeColor(types, key))),
      shown: shown.length,
    }
  }, [spatial.data, swapped, types, hidden, theme])
  const plotted = useRef(plot)
  const framed = useRef<string>(undefined)
  // A new filter frames the points it leaves, as a new source does.
  const framing =
    source && `${sourceKey(source)}|${swapped}|${filter.with.join()}|${filter.without.join()}`

  const live = useLive({
    count: total,
    loadMs: spatial.data?.durationMs,
    running: active && spatial.status === 'ready',
    onTick: spatial.reload,
  })

  const fit = useCallback(() => {
    const frame = plotFrame(plotted.current.entities)
    if (!map || !frame) {
      return
    }
    if ('center' in frame) {
      map.jumpTo(frame)
      return
    }
    const { bounds } = frame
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
    // A new style, as when switching to the detailed map, starts with none of Periscope's
    // data or settings, so everything that sets them runs again.
    created.on('style.load', () => setStyleKey((key) => key + 1))
    /** What's under the pointer: an entity, a group of them, or nothing. */
    const hitAt = ({ x, y }: { x: number; y: number }) => {
      const layers = HIT_LAYERS[current.current.display]
      if (layers.length === 0) {
        return undefined
      }
      const [hit] = created.queryRenderedFeatures(
        [
          [x - HIT_RADIUS, y - HIT_RADIUS],
          [x + HIT_RADIUS, y + HIT_RADIUS],
        ],
        { layers },
      )
      if (!hit) {
        return undefined
      }
      if (hit.properties.cluster) {
        const [lng, lat] = (hit.geometry as GeoJSON.Point).coordinates
        return { group: hit.properties.cluster_id as number, lngLat: [lng, lat] as LngLat }
      }
      return { entity: plotted.current.entities[hit.properties.index as number] as PlottedEntity | undefined }
    }
    created.on('click', ({ point, lngLat }) => {
      const hit = hitAt(point)
      if (current.current.measuring) {
        // Snaps to an entity when one is clicked, so distances between them are exact.
        const at: LngLat = hit?.entity?.lngLat ?? [lngLat.lng, lngLat.lat]
        setMeasured((points) => (points.length >= 2 ? [at] : [...points, at]))
        return
      }
      if (hit?.group !== undefined) {
        const groupedAt = hit.lngLat
        void created
          .getSource<GeoJSONSource>(CLUSTER_SOURCE)
          ?.getClusterExpansionZoom(hit.group)
          .then((zoom) => created.easeTo({ center: groupedAt, zoom }))
        return
      }
      setSelected(hit?.entity?.id)
    })
    created.on('mousemove', ({ point }) => {
      const hit = hitAt(point)
      created.getCanvas().style.cursor = current.current.measuring ? 'crosshair' : hit ? 'pointer' : ''
      setHover(hit?.entity?.key)
    })
    created.on('mouseout', () => setHover(undefined))
    // Dragging the map means looking elsewhere, so it stops following.
    created.on('dragstart', () => setFollowing(false))
    // Group counts are labels laid over the map, since MapLibre needs downloaded fonts to draw
    // text, so they're found again, at most once a frame, as the map moves.
    let frame = 0
    const placeGroups = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (current.current.display !== 'groups') {
          setGroups([])
          return
        }
        // Read from the grouped data, since the globe can't be asked what's drawn across the
        // whole screen. A group round the back of the globe, or off screen, gets no label.
        const centre: LngLat = created.getCenter().toArray()
        const canvas = created.getCanvas()
        const seen = new Map<number, Group>()
        for (const feature of created.querySourceFeatures(CLUSTER_SOURCE, { filter: ['has', 'point_count'] })) {
          const id = feature.properties.cluster_id as number
          const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates
          if (!current.current.flat && distanceKm(centre, [lng, lat]) > FAR_SIDE_KM) {
            continue
          }
          const { x, y } = created.project([lng, lat])
          if (x >= 0 && y >= 0 && x <= canvas.clientWidth && y <= canvas.clientHeight) {
            seen.set(id, { id, count: feature.properties.point_count as number, x, y })
          }
        }
        setGroups([...seen.values()])
      })
    }
    created.on('move', placeGroups)
    created.on('idle', placeGroups)
    // MapLibre only follows the window, and tabs resize this without touching it.
    const observer = new ResizeObserver(() => {
      created.resize()
      setWidth(element.clientWidth)
    })
    observer.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      setMap(undefined)
      created.remove()
    }
  }, [])

  useEffect(() => {
    plotted.current = plot
    map?.getSource<GeoJSONSource>(ENTITY_SOURCE)?.setData(plot.collection)
    map?.getSource<GeoJSONSource>(CLUSTER_SOURCE)?.setData(plot.collection)
    map?.getSource<GeoJSONSource>(LINK_SOURCE)?.setData(plot.links)
    if (plot.entities.length > 0 && framed.current !== framing) {
      framed.current = framing
      fit()
    }
  }, [fit, framing, map, plot, styleKey])

  const selectedKey = selected === undefined ? undefined : String(selected)
  // Only plain points pulse, since groups and heat would pulse where nothing shows.
  const everyNodePulses = plot.entities.length <= PULSE_LIMIT && display === 'points'
  useEffect(() => {
    map?.setFilter(SELECTED_LAYER, selectedFilter(selectedKey))
    map?.setFilter(PULSE_LAYER, everyNodePulses ? null : selectedFilter(selectedKey))
    map?.setPaintProperty(PULSE_LAYER, 'circle-stroke-color', [
      'case',
      selectedFilter(selectedKey),
      getComputedStyle(map.getContainer()).getPropertyValue('--primary').trim(),
      ['get', 'color'],
    ])
  }, [everyNodePulses, map, selectedKey, theme, styleKey])

  useEffect(() => {
    if (map) {
      applyTheme(map)
    }
  }, [map, theme, styleKey])

  useEffect(() => {
    // Links would only clutter a heat map.
    map?.setLayoutProperty(LINK_LAYER, 'visibility', showLinks && display !== 'heat' ? 'visible' : 'none')
  }, [map, showLinks, display, styleKey])

  useEffect(() => {
    if (!map) {
      return
    }
    const shown = new Set(DISPLAY_LAYERS[display])
    for (const layer of new Set(Object.values(DISPLAY_LAYERS).flat())) {
      map.setLayoutProperty(layer, 'visibility', shown.has(layer) ? 'visible' : 'none')
    }
    map.triggerRepaint()
  }, [map, display, styleKey])

  useEffect(() => {
    map?.setProjection({ type: flat ? 'mercator' : 'globe' })
  }, [map, flat, styleKey])

  // Keeps the selected entity in view as live updates move it.
  const followed = following ? plot.entities.find(({ id }) => id === selected) : undefined
  useEffect(() => {
    if (map && followed) {
      map.easeTo({ center: followed.lngLat, duration: FOLLOW_MS })
    }
  }, [map, followed])

  useEffect(() => {
    const [from, to] = measured
    const features: GeoJSON.Feature[] = measured.map((point) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: point },
    }))
    if (from && to) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: measureLine(from, to) },
      })
    }
    map?.getSource<GeoJSONSource>(MEASURE_SOURCE)?.setData({ type: 'FeatureCollection', features })
  }, [map, measured, styleKey])

  // Esc stops measuring, like leaving any other mode.
  useEffect(() => {
    if (!measuring) {
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMeasuring(false)
        setMeasured([])
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [measuring])

  function chooseDisplay(next: GlobeDisplay) {
    setDisplay(next)
    saveSetting(DISPLAY_KEY, next)
  }

  function chooseFlat(next: boolean) {
    setFlat(next)
    saveSetting(FLAT_KEY, String(next))
  }

  function chooseDetailed(next: boolean) {
    setDetailed(next)
    setDetailError(undefined)
    saveSetting(DETAILED_KEY, String(next))
  }

  // The bundled outlines, or OpenFreeMap's detailed map for the theme. Only the detailed map
  // contacts anything, and only once chosen. If it can't load, the outlines come back.
  const showing = useRef(false)
  useEffect(() => {
    if (!map) {
      return
    }
    if (!detailed) {
      if (showing.current) {
        showing.current = false
        map.setStyle(globeStyle(map.getContainer()), { diff: false })
      }
      return
    }
    let cancelled = false
    loadDetailedStyle(theme).then(
      (base) => {
        if (!cancelled) {
          showing.current = true
          map.setStyle(detailedStyle(base, map.getContainer()), { diff: false })
        }
      },
      () => {
        if (!cancelled) {
          setDetailError("Couldn't load the detailed map, so the outlines are back. It needs internet access.")
          setDetailed(false)
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [map, detailed, theme])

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
  const empty = hiddenMessage(emptyReason(total, plot.shown, filter))
  const hovered = hover === undefined ? undefined : plot.entities.find(({ key }) => key === hover)

  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {spatial.data ? `${count} entities on the globe` : <LoadingText />}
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
      <EntityFilterBar registry={registry} filter={filter} onChange={setFilter} />
      <div className="flex" style={{ height: MAP_HEIGHT }}>
      <div className="relative min-w-0 flex-1 overflow-hidden">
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
              <p className="font-semibold">{empty?.title ?? 'No coordinates found'}</p>
              <p className="max-w-md text-sm text-text-secondary">
                {empty?.body ??
                  `Nothing in ${sourceLabel(registry, source)} is a valid longitude and latitude. Pick another source above, or swap lat and lng.`}
              </p>
            </div>
          </div>
        )}
        {/* Counts for groups, laid over their circles. */}
        {groups.map(({ id, count: grouped, x, y }) => (
          <span
            key={id}
            aria-hidden
            data-testid="group-count"
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 font-mono text-[11px] font-semibold text-primary-foreground"
            style={{ left: x, top: y }}
          >
            {grouped}
          </span>
        ))}
        <div className="absolute top-3 left-3 flex flex-col items-start gap-1.5">
          <Segmented
            label="Projection"
            value={flat ? 'flat' : 'globe'}
            options={[
              { value: 'globe', label: 'Globe' },
              { value: 'flat', label: 'Flat', title: 'The whole world at once' },
            ]}
            onChange={(next) => chooseFlat(next === 'flat')}
          />
          <Segmented label="Show as" value={display} options={DISPLAYS} onChange={chooseDisplay} />
          <Segmented
            label="Map"
            value={detailed ? 'detailed' : 'outlines'}
            options={[
              { value: 'outlines', label: 'Outlines', title: 'Country outlines, built in, which work offline' },
              {
                value: 'detailed',
                label: 'Detailed',
                title: 'Roads and place names from OpenFreeMap, which needs internet access',
              },
            ]}
            onChange={(next) => chooseDetailed(next === 'detailed')}
          />
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="xs"
              aria-pressed={following}
              disabled={selected === undefined}
              title="Keep the selected entity in view as it moves. Turn on Live to see it move"
              className={cn('bg-card/95 shadow-xs', following && 'border-primary text-primary')}
              onClick={() => setFollowing(!following)}
            >
              Follow
            </Button>
            <Button
              variant="outline"
              size="xs"
              aria-pressed={measuring}
              title="Click two places or entities to measure the distance between them"
              className={cn('bg-card/95 shadow-xs', measuring && 'border-primary text-primary')}
              onClick={() => {
                setMeasuring(!measuring)
                setMeasured([])
              }}
            >
              Measure
            </Button>
          </div>
        </div>
        {detailError && (
          <p role="alert" className="absolute right-3 bottom-10 max-w-72 rounded-md border bg-card/95 px-3 py-1.5 text-[13px] shadow-xs">
            {detailError}
          </p>
        )}
        {measuring && (
          <div
            role="status"
            className="absolute bottom-3 left-3 flex items-center gap-2 rounded-md border bg-card/95 px-3 py-1.5 text-[13px] shadow-xs"
          >
            {measured.length < 2 ? (
              <span className="text-text-secondary">
                {measured.length === 0 ? 'Click a place or an entity to start.' : 'Click a second one.'}
              </span>
            ) : (
              <span className="font-mono">{formatDistance(distanceKm(measured[0], measured[1]))}</span>
            )}
            <span className="text-xs text-text-tertiary">Esc to stop</span>
          </div>
        )}
        <EntitySearch entities={plot.entities} onPick={focusOn} active={active} />
        <TypeLegend
          types={types}
          error={typesError}
          count={total}
          onLoad={loadTypes}
          hidden={hidden}
          onToggle={(label) => setHidden(toggled(hidden, label))}
        />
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
      <EntityDetailsSidebar
        connection={connection}
        entity={selected}
        active={active}
        hint="Click a point to see its details."
      />
      </div>
    </Console>
  )
}
