import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  CHILD_OF_COMPONENT,
  NAME_COMPONENT,
  TRANSFORM_COMPONENT,
  type Connection,
  type EntityId,
} from '@/brp/world'
import { Console } from '@/components/Console'
import { LiveToggle } from '@/components/LiveToggle'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useTheme } from '@/lib/theme'
import { LIVE_MS, useLive } from '@/lib/useLive'
import { useLoad } from '@/lib/useLoad'
import { usePulse } from '@/lib/usePulse'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { drawPulse, drawSpatial, RULER_SIZE } from '@/map/drawSpatial'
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
  nearestPoint,
  parentIndexes,
  type Plane,
  type Point,
  project,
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
  CustomSourceForm,
  EntityFilterBar,
  EntitySearch,
  MapTooltip,
  SourceSelect,
  TypeLegend,
} from '@/views/map/mapControls'
import { LoadingText } from '@/components/Loading'

const CANVAS_HEIGHT = 720
const ZOOM_STEP = 1.2

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

const WATCHED_TYPES = [NAME_COMPONENT, CHILD_OF_COMPONENT, TRANSFORM_COMPONENT]

export function SpatialMap({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  const [source, setSource] = useState(() => loadSource(connection.url))
  const [filter, setFilter] = useEntityFilter(registry)
  const load = useCallback(() => listSpatial(client, source, filter), [client, source, filter])
  const spatial = useLoad(load)
  useRefreshOnChange(spatial.reload, active, [...WATCHED_TYPES, source.component, ...filter.with, ...filter.without])
  const detect = useCallback(() => detectSources(client), [client])
  const detected = useLoad(detect)
  const canvas = useRef<HTMLCanvasElement>(null)
  const rings = useRef<HTMLCanvasElement>(null)
  const dragged = useRef<{ x: number; y: number; moved: boolean }>(undefined)
  const [width, setWidth] = useState(0)
  const theme = useTheme()
  const [chosenPlane, setPlane] = useState<Plane>()
  const [showLinks, setShowLinks] = useState(true)
  const [viewOverride, setViewOverride] = useState<View>()
  const [hover, setHover] = useState<number>()
  const [cursor, setCursor] = useState<Point>()
  const [customOpen, setCustomOpen] = useState(false)
  const [selected, setSelected] = useState<EntityId>()
  const [hidden, setHidden] = useState<string[]>([])

  const loaded = useMemo(() => spatial.data?.entities ?? [], [spatial.data])
  const entityCount = loaded.length
  const { types, error: typesError, load: loadTypes } = useEntityTypes(
    connection,
    source.component,
    entityCount,
    filter,
  )
  const entities = useMemo(() => withoutHidden(loaded, types, hidden), [loaded, types, hidden])
  const plane = chosenPlane ?? bestPlane(entities)
  const points = useMemo(() => entities.map((entity) => project(entity, plane)), [entities, plane])
  const fitted = useMemo(() => {
    const view = fitView(points, width - RULER_SIZE, CANVAS_HEIGHT - RULER_SIZE)
    return { ...view, offsetX: view.offsetX + RULER_SIZE }
  }, [points, width])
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

  usePulse(active && width > 0, ({ spread, opacity }) => {
    if (rings.current) {
      const options = { entities, points, view, selectedKey, types, width, height: CANVAS_HEIGHT }
      drawPulse(rings.current, { ...options, spread, opacity })
    }
  })

  useEffect(() => {
    const element = canvas.current?.parentElement
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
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
    const frame = requestAnimationFrame(() =>
      drawSpatial(element, {
        entities,
        points,
        parents,
        view,
        plane,
        showLinks,
        selectedKey,
        types,
        width,
        height: CANVAS_HEIGHT,
      }),
    )
    return () => cancelAnimationFrame(frame)
  }, [entities, points, parents, view, plane, showLinks, selectedKey, types, width, theme])

  function pointerAt(event: { clientX: number; clientY: number }) {
    const box = canvas.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  function handlePointerDown(event: PointerEvent) {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragged.current = { ...pointerAt(event), moved: false }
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
    setViewOverride(focusView(points[index], view, width, CANVAS_HEIGHT))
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
    setHover(nearestPoint(points, view, at))
  }

  function handlePointerUp(event: PointerEvent) {
    const clicked = dragged.current && !dragged.current.moved
    dragged.current = undefined
    if (clicked) {
      const index = nearestPoint(points, view, pointerAt(event))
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
            {spatial.data ? `${entities.length} entities plotted` : <LoadingText />}
          </p>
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
          />
          <NativeSelect
            aria-label="Plane"
            value={plane}
            onChange={(event) => {
              setPlane(event.target.value as Plane)
              setViewOverride(undefined)
            }}
          >
            <NativeSelectOption value="xy">XY plane</NativeSelectOption>
            <NativeSelectOption value="xz">XZ plane</NativeSelectOption>
          </NativeSelect>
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
      <div className="flex" style={{ height: CANVAS_HEIGHT }}>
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
            setCursor(undefined)
          }}
        />
        <canvas
          ref={rings}
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        {spatial.data && entities.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-6 text-center">
            <p className="font-semibold">{empty?.title ?? 'No positions found'}</p>
            <p className="max-w-md text-sm text-text-secondary">
              {empty?.body ??
                `Nothing readable as a position in ${sourceLabel(registry, source)}. Pick another source above, or restart the app if you added positions recently.`}
            </p>
          </div>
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
