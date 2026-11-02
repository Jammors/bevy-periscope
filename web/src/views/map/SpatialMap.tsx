import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from 'react'
import { entityLabel, type Connection, type EntityId } from '@/brp/world'
import { Console } from '@/components/Console'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useLoad } from '@/lib/useLoad'
import {
  bestPlane,
  fitView,
  listSpatial,
  nearestPoint,
  type Plane,
  type Point,
  project,
  type SpatialEntity,
  toScreen,
  type View,
  zoomAt,
} from '@/map/spatial'
import { Inspector } from '@/views/Inspector'

const CANVAS_HEIGHT = 720
const ZOOM_STEP = 1.2

type MapViewProps = { connection: Connection; switcher: ReactNode }

function cssColor(element: HTMLElement, name: string) {
  return getComputedStyle(element).getPropertyValue(name).trim()
}

type DrawOptions = {
  entities: SpatialEntity[]
  points: Point[]
  view: View
  showLinks: boolean
  selectedKey?: string
  width: number
}

function draw(canvas: HTMLCanvasElement, options: DrawOptions) {
  const { entities, points, view, showLinks, selectedKey, width } = options
  const ratio = window.devicePixelRatio || 1
  canvas.width = width * ratio
  canvas.height = CANVAS_HEIGHT * ratio
  const context = canvas.getContext('2d')
  if (!context) {
    return
  }
  context.scale(ratio, ratio)
  context.clearRect(0, 0, width, CANVAS_HEIGHT)

  if (showLinks) {
    const byKey = new Map(entities.map((entity, i) => [entity.key, i]))
    context.strokeStyle = cssColor(canvas, '--ps-border-control')
    context.lineWidth = 1
    context.beginPath()
    entities.forEach(({ parentKey }, i) => {
      const parent = parentKey === undefined ? undefined : byKey.get(parentKey)
      if (parent === undefined) return
      const from = toScreen(points[parent], view)
      const to = toScreen(points[i], view)
      context.moveTo(from.x, from.y)
      context.lineTo(to.x, to.y)
    })
    context.stroke()
  }

  context.fillStyle = cssColor(canvas, '--ps-data-number')
  for (const point of points) {
    const { x, y } = toScreen(point, view)
    if (x >= 0 && x <= width && y >= 0 && y <= CANVAS_HEIGHT) {
      context.fillRect(x - 1.5, y - 1.5, 3, 3)
    }
  }

  const selected = entities.findIndex(({ key }) => key === selectedKey)
  if (selected !== -1) {
    const { x, y } = toScreen(points[selected], view)
    context.strokeStyle = cssColor(canvas, '--primary')
    context.lineWidth = 2
    context.beginPath()
    context.arc(x, y, 7, 0, Math.PI * 2)
    context.stroke()
  }
}

export function SpatialMap({ connection, switcher }: MapViewProps) {
  const { client } = connection
  const load = useCallback(() => listSpatial(client), [client])
  const spatial = useLoad(load)
  const canvas = useRef<HTMLCanvasElement>(null)
  const dragged = useRef<{ x: number; y: number; moved: boolean }>(undefined)
  const [width, setWidth] = useState(0)
  const [chosenPlane, setPlane] = useState<Plane>()
  const [showLinks, setShowLinks] = useState(true)
  const [viewOverride, setViewOverride] = useState<View>()
  const [hover, setHover] = useState<{ index: number; at: Point }>()
  const [selected, setSelected] = useState<EntityId>()

  const entities = useMemo(() => spatial.data?.entities ?? [], [spatial.data])
  const plane = chosenPlane ?? bestPlane(entities)
  const points = useMemo(() => entities.map((entity) => project(entity, plane)), [entities, plane])
  const fitted = useMemo(() => fitView(points, width, CANVAS_HEIGHT), [points, width])
  const view = viewOverride ?? fitted
  const selectedKey = selected === undefined ? undefined : String(selected)

  useEffect(() => {
    const element = canvas.current?.parentElement
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (canvas.current && width > 0) {
      draw(canvas.current, { entities, points, view, showLinks, selectedKey, width })
    }
  }, [entities, points, view, showLinks, selectedKey, width])

  function pointerAt(event: { clientX: number; clientY: number }) {
    const box = canvas.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  function handlePointerDown(event: PointerEvent) {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragged.current = { ...pointerAt(event), moved: false }
  }

  function handlePointerMove(event: PointerEvent) {
    const at = pointerAt(event)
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
            connection={connection}
            entity={selected}
            onChanged={spatial.reload}
            onDespawned={() => {
              setSelected(undefined)
              spatial.reload()
            }}
          />
        )
      }
      stats={[
        { label: 'Plotted', value: entities.length },
        { label: 'With a parent', value: linked },
        {
          label: 'Load time',
          value: spatial.data ? `${Math.round(spatial.data.durationMs)}ms` : '–',
          note: 'can pause the app',
          alert: true,
        },
      ]}
    >
      <div className="relative overflow-hidden" style={{ height: CANVAS_HEIGHT }}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Top-down map of ${entities.length} entities. Use the Entities tab for a keyboard-friendly list.`}
          className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => setHover(undefined)}
          onWheel={handleWheel}
        />
        {spatial.data && entities.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-6 text-center">
            <p className="font-semibold">No entities have a position</p>
            <p className="max-w-md text-sm text-text-secondary">
              This view plots entities with a GlobalTransform. Add Transform to an entity to see it
              here, and restart the app if you added one recently.
            </p>
          </div>
        )}
        {hover && hovered && (
          <span
            className="pointer-events-none absolute rounded-sm border bg-popover px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap"
            style={{ left: hover.at.x + 12, top: hover.at.y - 28 }}
          >
            {hovered.name ?? 'Unnamed'} · {entityLabel(hovered.id)}
          </span>
        )}
      </div>
    </Console>
  )
}
