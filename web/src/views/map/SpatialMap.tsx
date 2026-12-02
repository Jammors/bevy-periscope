import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Crosshair } from 'lucide-react'
import {
  CHILD_OF_COMPONENT,
  NAME_COMPONENT,
  TRANSFORM_COMPONENT,
  type Connection,
  type EntityId,
} from '@/brp/world'
import { Console, CONSOLE_BODY } from '@/components/Console'
import { cn } from '@/lib/utils'
import { LiveToggle } from '@/components/LiveToggle'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Label } from '@/components/ui/label'
import { Dropdown } from '@/components/Dropdown'
import { useTheme } from '@/lib/theme'
import { LIVE_MS, useLive } from '@/lib/useLive'
import { useLoad } from '@/lib/useLoad'
import { usePulse } from '@/lib/usePulse'
import { SPLIT_ROWS } from '@/brp/parts'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { type Drawn, drawPulse, drawSpatial, PULSE_LIMIT, RULER_SIZE } from '@/map/drawSpatial'
import type { MergedMarker } from '@/map/merge'
import {
  DEFAULT_SOURCE,
  detectSources,
  loadSource,
  type PositionSource,
  saveSource,
  sourceLabel,
} from '@/map/positionSource'
import {
  bestPlane,
  fitView,
  focusView,
  formatUnits,
  gridStep,
  listSpatial,
  ownComponents,
  SPATIAL_BUDGET,
  nearestPoint,
  parentIndexes,
  type Plane,
  type Point,
  project,
  type Spatial,
  type SpatialEntity,
  toScreen,
  toWorld,
  emptyReason,
  hiddenMessage,
  toggled,
  type View,
  withoutHidden,
  worldCoordinates,
  zoomAt,
} from '@/map/spatial'
import { useEntityFilter } from '@/map/useEntityFilter'
import { useEntityTypes } from '@/map/useEntityTypes'
import { EntityDetailsSidebar } from '@/views/map/EntityDetails'
import {
  BudgetBanner,
  CountTooltip,
  CustomSourceForm,
  EntityFilterBar,
  EntitySearch,
  MapTooltip,
  OnlyYoursToggle,
  SourceSelect,
  TypeLegend,
} from '@/views/map/mapControls'
import { LoadingText } from '@/components/Loading'

// The card's body is 720px tall until it fills the screen, and then it's measured.
const CANVAS_HEIGHT = 720
const ZOOM_STEP = 1.2
/** How much a click on a merged marker zooms in. */
const MARKER_ZOOM = 4

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

const WATCHED_TYPES = [NAME_COMPONENT, CHILD_OF_COMPONENT, TRANSFORM_COMPONENT]
/** Stands in for a load that hasn't started yet. */
const waitForever = () => new Promise<never>(() => {})

export function SpatialMap({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  const [source, setSource] = useState(() => loadSource(connection.url))
  const [filter, setFilter] = useEntityFilter(registry)
  // Past the budget, about that many are read until Load all is chosen.
  const [loadAll, setLoadAll] = useState(false)
  // Unset follows the world's size: only your entities above the budget, every one below it.
  const [ownChoice, setOwnChoice] = useState<boolean>()
  const hasOwn = useMemo(() => ownComponents(registry).length > 0, [registry])
  // A large world arrives in parts, drawn as each comes in.
  const load = useCallback(
    (report: (partial: Spatial) => void) =>
      listSpatial(client, registry, source, filter, {
        budget: loadAll ? Infinity : SPATIAL_BUDGET,
        ownOnly: ownChoice ?? 'auto',
        onProgress: report,
      }),
    [client, registry, source, filter, loadAll, ownChoice],
  )
  const spatial = useLoad(load)
  useRefreshOnChange(spatial.reload, active, [...WATCHED_TYPES, source.component, ...filter.with, ...filter.without])
  const detect = useCallback(() => detectSources(client), [client])
  // Looking for other position sources reads every ID and a sample of entities. That slowed
  // the first read of positions by sharing the browser's few connections, so it waits for
  // it, and on a large world, where it also slowed the legend, until the picker is opened.
  const [detecting, setDetecting] = useState(false)
  const [picking, setPicking] = useState(false)
  const settled = spatial.status !== 'loading'
  if (!detecting && settled && (picking || (spatial.data?.entities.length ?? 0) <= SPLIT_ROWS)) setDetecting(true)
  const detected = useLoad(detecting ? detect : waitForever)
  const canvas = useRef<HTMLCanvasElement>(null)
  const rings = useRef<HTMLCanvasElement>(null)
  const dragged = useRef<{ x: number; y: number; moved: boolean }>(undefined)
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(CANVAS_HEIGHT)
  const theme = useTheme()
  const [chosenPlane, setPlane] = useState<Plane>()
  // Off to start with: on a crowded map, drawing every parent link made dragging feel slow.
  const [showLinks, setShowLinks] = useState(false)
  const [viewOverride, setViewOverride] = useState<View>()
  const [hover, setHover] = useState<number>()
  const [hoverMarker, setHoverMarker] = useState<MergedMarker>()
  // What the last drawing merged, to find a marker under the pointer.
  const drawn = useRef<Drawn>({})
  const [cursor, setCursor] = useState<Point>()
  const [customOpen, setCustomOpen] = useState(false)
  const [selected, setSelected] = useState<EntityId>()
  const [hidden, setHidden] = useState<string[]>([])

  const loaded = useMemo(() => spatial.data?.entities ?? [], [spatial.data])
  const arriving = spatial.data?.complete === false
  // Counted once every part is in, so the legend doesn't start on part of the world.
  const entityCount = arriving ? 0 : loaded.length
  const { types, error: typesError, load: loadTypes } = useEntityTypes(
    connection,
    source.component,
    entityCount,
    filter,
    loaded,
    spatial.data?.total,
  )
  const entities = useMemo(() => withoutHidden(loaded, types, hidden), [loaded, types, hidden])
  // Worked out once per set of points: it reads every one, and the view renders on every
  // frame of a drag.
  const autoPlane = useMemo(() => bestPlane(entities), [entities])
  const plane = chosenPlane ?? autoPlane
  const points = useMemo(() => entities.map((entity) => project(entity, plane)), [entities, plane])
  const fitted = useMemo(() => {
    const view = fitView(points, width - RULER_SIZE, height - RULER_SIZE)
    return { ...view, offsetX: view.offsetX + RULER_SIZE }
  }, [points, width, height])
  const view = viewOverride ?? fitted
  const selectedKey = selected === undefined ? undefined : String(selected)
  const parents = useMemo(() => parentIndexes(entities), [entities])
  const live = useLive({
    count: entityCount,
    loadMs: spatial.data?.durationMs,
    running: active && spatial.status === 'ready' && width > 0,
    onTick: () => {
      // Holds the framing still, so the view doesn't shift as points move.
      if (entityCount > 0) {
        setViewOverride((current) => current ?? view)
        setPlane((current) => current ?? plane)
      }
      spatial.reload()
    },
  })

  // Only while something can pulse, since working out where every point sits on screen for
  // each frame of it slowed dragging a large map.
  const pulsing = selectedKey !== undefined || entities.length <= PULSE_LIMIT
  usePulse(active && width > 0 && pulsing, ({ spread, opacity }) => {
    if (rings.current) {
      const options = { entities, points, view, selectedKey, types, width, height }
      drawPulse(rings.current, { ...options, spread, opacity })
    }
  })

  useEffect(() => {
    const element = canvas.current?.parentElement
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry.contentRect.width)
      setHeight(entry.contentRect.height)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = canvas.current
    if (!element || width === 0) {
      return
    }
    // Waits for the next frame, so a burst of wheel events draws once. The canvas reads
    // the theme's colours as it draws, so a theme change redraws too.
    const frame = requestAnimationFrame(() => {
      drawn.current = drawSpatial(element, {
        entities,
        points,
        parents,
        view,
        plane,
        showLinks,
        selectedKey,
        types,
        width,
        height,
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [entities, points, parents, view, plane, showLinks, selectedKey, types, width, height, theme])

  function pointerAt(event: { clientX: number; clientY: number }) {
    const box = canvas.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  function handlePointerDown(event: PointerEvent) {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragged.current = { ...pointerAt(event), moved: false }
    setHoverMarker(undefined)
  }

  function chooseSource(next: PositionSource) {
    setSource(next)
    saveSource(connection.url, next)
    setPlane(undefined)
    setViewOverride(undefined)
    setSelected(undefined)
    setCustomOpen(false)
  }

  function focusOn(entity: SpatialEntity) {
    const index = entities.indexOf(entity)
    setViewOverride(focusView(points[index], view, width, height))
    setSelected(entity.id)
  }

  function handlePointerMove(event: PointerEvent) {
    const at = pointerAt(event)
    setCursor(toWorld(at, view))
    const drag = dragged.current
    if (drag) {
      if (Math.abs(at.x - drag.x) + Math.abs(at.y - drag.y) > 2) {
        drag.moved = true
        setViewOverride({
          ...view,
          offsetX: view.offsetX + at.x - drag.x,
          offsetY: view.offsetY + at.y - drag.y,
        })
        drag.x = at.x
        drag.y = at.y
      }
      return
    }
    // A merged marker stands for several points, so it's named by how many, not by one of them.
    const marker = drawn.current.markerAt?.(at)
    setHoverMarker(marker)
    setHover(marker ? undefined : nearestPoint(points, view, at))
  }

  function handlePointerUp(event: PointerEvent) {
    const clicked = dragged.current && !dragged.current.moved
    dragged.current = undefined
    if (clicked) {
      const at = pointerAt(event)
      // Clicking a merged marker zooms in on it, until its points draw apart.
      const marker = drawn.current.markerAt?.(at)
      if (marker) {
        setViewOverride(zoomAt(view, MARKER_ZOOM, { x: marker.x, y: marker.y }))
        setHoverMarker(undefined)
        return
      }
      const index = nearestPoint(points, view, at)
      if (index !== undefined) setSelected(entities[index].id)
    }
  }

  function handleWheel(event: { deltaY: number; clientX: number; clientY: number }) {
    const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP
    setViewOverride(zoomAt(view, factor, pointerAt(event)))
  }

  // Listened for directly, since React's wheel handler is passive and can't stop the page
  // scrolling while the map zooms, which also moves the map out from under the pointer.
  const zoom = useRef(handleWheel)
  useEffect(() => {
    zoom.current = handleWheel
  })
  const failed = spatial.status === 'failed'
  useEffect(() => {
    const element = canvas.current
    if (!element) {
      return
    }
    const handle = (event: globalThis.WheelEvent) => {
      event.preventDefault()
      zoom.current(event)
    }
    element.addEventListener('wheel', handle, { passive: false })
    return () => element.removeEventListener('wheel', handle)
  }, [failed])

  if (failed) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {spatial.error}
      </p>
    )
  }

  const hovered = hover === undefined ? undefined : entities[hover]
  const step = gridStep(view.scale)
  const coordinates = cursor && worldCoordinates(cursor, plane)
  const empty = hiddenMessage(emptyReason(loaded.length, entities.length, filter))
  const linked = entities.filter(({ parentKey }) => parentKey !== undefined).length
  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {!spatial.data ? (
              <LoadingText />
            ) : arriving ? (
              <LoadingText>{entities.length} entities so far…</LoadingText>
            ) : !spatial.data.named ? (
              // Positions are all in, and the names and parent links follow.
              <LoadingText>{entities.length} entities plotted, reading names…</LoadingText>
            ) : (
              `${entities.length} entities plotted`
            )}
          </p>
          {hasOwn && (
            <OnlyYoursToggle
              id="spatial-own"
              checked={ownChoice ?? spatial.data?.ownOnly ?? false}
              onChange={setOwnChoice}
            />
          )}
          <div className="flex items-center gap-2">
            <Checkbox
              id="spatial-links"
              checked={showLinks}
              onCheckedChange={(checked) => setShowLinks(checked)}
            />
            <Label htmlFor="spatial-links">Parent links</Label>
          </div>
          <SourceSelect
            connection={connection}
            label="Position from"
            value={source}
            options={[DEFAULT_SOURCE, source, ...(detected.data ?? [])]}
            customOpen={customOpen}
            onChoose={chooseSource}
            onCustom={() => setCustomOpen(true)}
            onFocus={() => setPicking(true)}
            finding={picking && detected.status === 'loading'}
          />
          <Dropdown
            aria-label="Plane"
            value={plane}
            onValueChange={(next) => {
              setPlane(next as Plane)
              setViewOverride(undefined)
            }}
            options={[
              { value: 'xy', label: 'XY plane' },
              { value: 'xz', label: 'XZ plane' },
            ]}
          />
          <LiveToggle
            live={live.intervalMs > 0}
            running={active}
            onChange={(on) => live.choose(on ? LIVE_MS : 0)}
          />
          <Button variant="outline" size="sm" onClick={() => setViewOverride(undefined)}>
            Fit
          </Button>
          <Button variant="outline" size="sm" onClick={spatial.reload}>
            Refresh
          </Button>
        </>
      }
      stats={[
        { label: 'Plotted', value: entities.length },
        { label: 'With a parent', value: linked },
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
      {spatial.data?.truncated && !arriving && (
        <BudgetBanner shown={loaded.length} total={spatial.data.total} onLoadAll={() => setLoadAll(true)} />
      )}
      <div className={cn('flex', CONSOLE_BODY)}>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Top-down map of ${entities.length} entities. Use the Entities tab for a keyboard-friendly list.`}
          className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHover(undefined)
            setHoverMarker(undefined)
            setCursor(undefined)
          }}
        />
        <canvas
          ref={rings}
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        {spatial.data && !arriving && entities.length === 0 && (
          <Empty className="absolute inset-0">
            <EmptyHeader className="max-w-md">
              <EmptyMedia variant="icon">
                <Crosshair />
              </EmptyMedia>
              <EmptyTitle>{empty?.title ?? 'No positions found'}</EmptyTitle>
              <EmptyDescription>
                {empty?.body ??
                  `Nothing readable as a position in ${sourceLabel(registry, source)}. Pick another source above, or restart the app if you added positions recently.`}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        <div className="pointer-events-none absolute right-3 bottom-8 flex flex-col items-end gap-1">
          {coordinates && (
            <p className="rounded-sm bg-card px-1.5 py-0.5 font-mono text-[11px] text-text-secondary tabular-nums">
              {coordinates.first} {formatUnits(coordinates.firstValue)}, {coordinates.second}{' '}
              {formatUnits(coordinates.secondValue)}
            </p>
          )}
          <div className="flex flex-col items-center gap-0.5 rounded-sm bg-card px-1.5 py-1">
            <span className="font-mono text-[11px] text-text-secondary">
              {formatUnits(step)} units
            </span>
            <span
              aria-hidden
              className="h-1 border-x border-b border-text-secondary"
              style={{ width: step * view.scale }}
            />
          </div>
        </div>
        <EntitySearch entities={entities} onPick={focusOn} active={active} />
        <TypeLegend
          types={types}
          error={typesError}
          count={entityCount}
          onLoad={loadTypes}
          hidden={hidden}
          onToggle={(label) => setHidden(toggled(hidden, label))}
        />
        {hoverMarker && (
          <CountTooltip at={{ x: hoverMarker.x, y: hoverMarker.y }} mapWidth={width} count={hoverMarker.count} />
        )}
        {hover !== undefined && hovered && (
          <MapTooltip
            at={toScreen(points[hover], view)}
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
