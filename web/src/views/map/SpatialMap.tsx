import {
  type FormEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from 'react'
import {
  CHILD_OF_COMPONENT,
  entityLabel,
  NAME_COMPONENT,
  TRANSFORM_COMPONENT,
  type Connection,
  type EntityId,
} from '@/brp/world'
import { ComponentPicker } from '@/components/ComponentPicker'
import { Console } from '@/components/Console'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useLoad } from '@/lib/useLoad'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { categoryColor, drawSpatial, RULER_SIZE } from '@/map/drawSpatial'
import {
  DEFAULT_SOURCE,
  detectSources,
  loadSource,
  type PositionSource,
  saveSource,
} from '@/map/positionSource'
import {
  AUTO_TYPE_LIMIT,
  bestPlane,
  fitView,
  focusView,
  formatUnits,
  gridStep,
  listEntityTypes,
  listSpatial,
  nearestPoint,
  parentIndexes,
  type Plane,
  type Point,
  project,
  searchEntities,
  type SpatialEntity,
  toWorld,
  type TypeMap,
  type View,
  worldCoordinates,
  zoomAt,
} from '@/map/spatial'
import { nextPollDelay } from '@/query/run'
import { type Registry, resolveComponent, shortName } from '@/schema/registry'
import { Inspector } from '@/views/Inspector'

const CANVAS_HEIGHT = 720
const ZOOM_STEP = 1.2

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

const LIVE_OPTIONS = [
  { label: 'Live: off', intervalMs: 0 },
  { label: 'Live: 250ms', intervalMs: 250 },
  { label: 'Live: 1s', intervalMs: 1000 },
  { label: 'Live: 5s', intervalMs: 5000 },
]
const DEFAULT_LIVE_MS = 1000

const WATCHED_TYPES = [NAME_COMPONENT, CHILD_OF_COMPONENT, TRANSFORM_COMPONENT]
const CUSTOM_SOURCE = 'custom'

function sourceKey({ component, path }: PositionSource) {
  return `${component}|${path}`
}

function sourceLabel(registry: Registry, { component, path }: PositionSource) {
  const name = shortName(registry, component)
  return path === '' ? name : `${name}.${path}`
}

export function SpatialMap({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  const [source, setSource] = useState(() => loadSource(connection.url))
  const load = useCallback(() => listSpatial(client, source), [client, source])
  const spatial = useLoad(load)
  useRefreshOnChange(spatial.reload, active, [...WATCHED_TYPES, source.component])
  const detect = useCallback(() => detectSources(client), [client])
  const detected = useLoad(detect)
  const canvas = useRef<HTMLCanvasElement>(null)
  const dragged = useRef<{ x: number; y: number; moved: boolean }>(undefined)
  const [width, setWidth] = useState(0)
  const [chosenPlane, setPlane] = useState<Plane>()
  const [showLinks, setShowLinks] = useState(true)
  const [viewOverride, setViewOverride] = useState<View>()
  const [hover, setHover] = useState<{ index: number; at: Point }>()
  const [cursor, setCursor] = useState<Point>()
  const [search, setSearch] = useState('')
  const [types, setTypes] = useState<TypeMap>()
  const [typesError, setTypesError] = useState<string>()
  const [customOpen, setCustomOpen] = useState(false)
  const [customComponent, setCustomComponent] = useState('')
  const [customPath, setCustomPath] = useState('')
  const [customError, setCustomError] = useState<string>()
  const [selected, setSelected] = useState<EntityId>()
  const [chosenInterval, setChosenInterval] = useState<number>()

  const entities = useMemo(() => spatial.data?.entities ?? [], [spatial.data])
  const plane = chosenPlane ?? bestPlane(entities)
  const points = useMemo(() => entities.map((entity) => project(entity, plane)), [entities, plane])
  const fitted = useMemo(() => {
    const view = fitView(points, width - RULER_SIZE, CANVAS_HEIGHT - RULER_SIZE)
    return { ...view, offsetX: view.offsetX + RULER_SIZE }
  }, [points, width])
  const view = viewOverride ?? fitted
  const selectedKey = selected === undefined ? undefined : String(selected)
  const results = useMemo(() => searchEntities(entities, search), [entities, search])
  const parents = useMemo(() => parentIndexes(entities), [entities])
  const entityCount = entities.length
  // Every update reads the whole map, so a big world has to opt in.
  const intervalMs = chosenInterval ?? (entityCount <= AUTO_TYPE_LIMIT ? DEFAULT_LIVE_MS : 0)
  const loadMs = spatial.data?.durationMs
  const pollDelayMs =
    intervalMs > 0 && loadMs !== undefined ? nextPollDelay(intervalMs, loadMs) : undefined
  const { status, reload } = spatial

  useEffect(() => {
    if (!active || pollDelayMs === undefined || status !== 'ready' || width === 0) {
      return
    }
    const timer = setTimeout(() => {
      // Holds the framing still, so the view doesn't shift as points move.
      if (entityCount > 0) {
        setViewOverride((current) => current ?? view)
        setPlane((current) => current ?? plane)
      }
      reload()
    }, pollDelayMs)
    return () => clearTimeout(timer)
  }, [active, entityCount, plane, pollDelayMs, reload, status, view, width])

  const loadTypes = useCallback(async () => {
    try {
      setTypes(await listEntityTypes(client, registry, source.component))
      setTypesError(undefined)
    } catch (caught) {
      setTypesError(caught instanceof Error ? caught.message : String(caught))
    }
  }, [client, registry, source.component])

  useEffect(() => {
    if (entityCount > 0 && entityCount <= AUTO_TYPE_LIMIT) {
      void loadTypes()
    }
  }, [entityCount, loadTypes])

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
    // Waits for the next frame, so a burst of wheel events draws once.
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
  }, [entities, points, parents, view, plane, showLinks, selectedKey, types, width])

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
    setTypes(undefined)
    setSelected(undefined)
    setCustomOpen(false)
  }

  function applyCustomSource(event: FormEvent) {
    event.preventDefault()
    const component = resolveComponent(registry, customComponent)
    if (component) {
      chooseSource({ component, path: customPath.trim() })
    } else {
      setCustomError(`Unknown component: ${customComponent || '(empty)'}`)
    }
  }

  function handleSourceChange(value: string) {
    if (value === CUSTOM_SOURCE) {
      setCustomOpen(true)
      return
    }
    const [component, path] = value.split('|')
    chooseSource({ component, path })
  }

  function focusOn(entity: SpatialEntity) {
    const index = entities.indexOf(entity)
    setViewOverride(focusView(points[index], view, width, CANVAS_HEIGHT))
    setSelected(entity.id)
    setSearch('')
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
    const index = nearestPoint(points, view, at)
    setHover(index === undefined ? undefined : { index, at })
  }

  function handlePointerUp(event: PointerEvent) {
    const clicked = dragged.current && !dragged.current.moved
    dragged.current = undefined
    if (clicked) {
      const index = nearestPoint(points, view, pointerAt(event))
      if (index !== undefined) setSelected(entities[index].id)
    }
  }

  function handleWheel(event: WheelEvent) {
    const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP
    setViewOverride(zoomAt(view, factor, pointerAt(event)))
  }

  if (spatial.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {spatial.error}
      </p>
    )
  }

  const hovered = hover && entities[hover.index]
  const sources = [DEFAULT_SOURCE, source, ...(detected.data ?? [])].filter(
    (option, i, all) => all.findIndex((other) => sourceKey(other) === sourceKey(option)) === i,
  )
  const step = gridStep(view.scale)
  const coordinates = cursor && worldCoordinates(cursor, plane)
  const linked = entities.filter(({ parentKey }) => parentKey !== undefined).length
  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {spatial.data ? `${entities.length} entities plotted` : 'Loading…'}
          </p>
          <div className="flex items-center gap-2">
            <Checkbox
              id="spatial-links"
              checked={showLinks}
              onCheckedChange={(checked) => setShowLinks(checked)}
            />
            <Label htmlFor="spatial-links">Parent links</Label>
          </div>
          <NativeSelect
            aria-label="Position from"
            value={customOpen ? CUSTOM_SOURCE : sourceKey(source)}
            onChange={(event) => handleSourceChange(event.target.value)}
          >
            {sources.map((option) => (
              <NativeSelectOption key={sourceKey(option)} value={sourceKey(option)}>
                {sourceLabel(registry, option)}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value={CUSTOM_SOURCE}>Custom…</NativeSelectOption>
          </NativeSelect>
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
          <NativeSelect
            aria-label="Live map"
            value={intervalMs}
            onChange={(event) => setChosenInterval(Number(event.target.value))}
          >
            {LIVE_OPTIONS.map((option) => (
              <NativeSelectOption key={option.intervalMs} value={option.intervalMs}>
                {option.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button variant="outline" size="sm" onClick={() => setViewOverride(undefined)}>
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
        { label: 'Plotted', value: entities.length },
        { label: 'With a parent', value: linked },
        {
          label: 'Load time',
          value: spatial.data ? `${Math.round(spatial.data.durationMs)}ms` : '–',
          note:
            pollDelayMs !== undefined && pollDelayMs > intervalMs
              ? 'live slowed to protect the app'
              : 'can pause the app',
          alert: true,
        },
      ]}
    >
      {customOpen && (
        <form
          className="flex flex-wrap items-center gap-2 border-b px-5 py-3"
          onSubmit={applyCustomSource}
        >
          <ComponentPicker
            label="Position component"
            className="min-w-48 flex-1"
            registry={registry}
            placeholder="Component"
            value={customComponent}
            onChange={setCustomComponent}
            onPick={(type) => setCustomComponent(type.typePath)}
          />
          <Input
            aria-label="Position field"
            className="max-w-56 min-w-32 flex-1"
            placeholder="Field, like location"
            value={customPath}
            onChange={(event) => setCustomPath(event.target.value)}
          />
          <Button type="submit" size="sm">
            Use position
          </Button>
          {customError && (
            <p role="alert" className="w-full text-xs text-destructive">
              {customError}
            </p>
          )}
        </form>
      )}
      <div className="relative overflow-hidden" style={{ height: CANVAS_HEIGHT }}>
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
          onWheel={handleWheel}
        />
        {spatial.data && entities.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-6 text-center">
            <p className="font-semibold">No positions found</p>
            <p className="max-w-md text-sm text-text-secondary">
              Nothing readable as a position in {sourceLabel(registry, source)}. Pick another source
              above, or restart the app if you added positions recently.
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
        <div className="absolute top-3 left-9 flex w-60 flex-col gap-1">
          <Input
            aria-label="Find an entity"
            className="bg-card"
            placeholder="Find an entity"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results[0]) focusOn(results[0])
            }}
          />
          {search.trim() !== '' && results.length === 0 && (
            <p className="rounded-md border bg-popover p-2 text-[13px] text-text-secondary">
              No plotted entities match. Only entities with a position appear here.
            </p>
          )}
          {results.length > 0 && (
            <ul className="rounded-md border bg-popover p-1">
              {results.map((entity) => (
                <li key={entity.key}>
                  <button
                    type="button"
                    className="flex w-full justify-between gap-2 rounded-sm px-2 py-1 text-left text-[13px] hover:bg-accent"
                    onClick={() => focusOn(entity)}
                  >
                    <span className="truncate">{entity.name}</span>
                    <span className="font-mono text-[11px] text-text-tertiary">
                      {entityLabel(entity.id)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="absolute top-3 right-3 flex max-w-56 flex-col gap-1 rounded-md bg-card/90 p-2">
          {types ? (
            types.legend.map(({ label, count }) => (
              <p key={label} className="flex items-center gap-2 text-xs">
                <span
                  aria-hidden
                  data-testid="legend-swatch"
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: `var(${categoryColor(types.legend, label)})` }}
                />
                <span className="truncate">{label}</span>
                <span className="ml-auto font-mono text-[11px] text-text-tertiary">{count}</span>
              </p>
            ))
          ) : entityCount > AUTO_TYPE_LIMIT ? (
            <>
              <Button variant="outline" size="sm" onClick={loadTypes}>
                Colour by type
              </Button>
              <p className="text-xs text-text-secondary">This can briefly pause a large app.</p>
            </>
          ) : (
            entityCount > 0 && <p className="text-xs text-text-secondary">Loading types…</p>
          )}
          {typesError && (
            <p role="alert" className="text-xs break-all text-destructive">
              {typesError}
            </p>
          )}
        </div>
        {hover && hovered && (
          <span
            className="pointer-events-none absolute rounded-sm border bg-popover px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap"
            style={{ left: hover.at.x + 12, top: hover.at.y - 28 }}
          >
            {hovered.name ?? 'Unnamed'} · {entityLabel(hovered.id)}
            {types?.labels.get(hovered.key) ? ` · ${types.labels.get(hovered.key)}` : ''}
          </span>
        )}
      </div>
    </Console>
  )
}
