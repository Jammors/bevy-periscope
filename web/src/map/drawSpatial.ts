import {
  formatUnits,
  gridLines,
  gridStep,
  OTHER_CATEGORY,
  placeLabels,
  type Plane,
  type Point,
  type SpatialEntity,
  toScreen,
  toWorld,
  type TypeMap,
  type View,
} from '@/map/spatial'

export const RULER_SIZE = 24

const LARGE_NODE = 4.5
const SMALL_NODE = 2.5
/** Beyond this many on screen, smaller nodes stop them merging into a blob. */
const CROWDED = 4000
/** With more names than this on screen, labels would only add noise. */
const MAX_NAMED = 90
/** Colours in legend order, with the last for Other. */
export const CATEGORY_COLORS = [
  '--ps-category-1',
  '--ps-category-2',
  '--ps-category-3',
  '--ps-category-4',
  '--ps-category-5',
  '--ps-category-6',
  '--ps-category-7',
]
const OTHER_COLOR = '--ps-text-tertiary'
const DEFAULT_COLOR = '--ps-category-1'

export function categoryColor(legend: TypeMap['legend'], label: string) {
  if (label === OTHER_CATEGORY) {
    return OTHER_COLOR
  }
  const index = legend.findIndex((entry) => entry.label === label)
  return CATEGORY_COLORS[index] ?? OTHER_COLOR
}

export type DrawOptions = {
  entities: SpatialEntity[]
  points: Point[]
  view: View
  plane: Plane
  showLinks: boolean
  selectedKey?: string
  types?: TypeMap
  width: number
  height: number
}

function css(canvas: HTMLCanvasElement, name: string) {
  return getComputedStyle(canvas).getPropertyValue(name).trim()
}

function drawGrid(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  { view, width, height }: DrawOptions,
) {
  const step = gridStep(view.scale)
  const topLeft = toWorld({ x: RULER_SIZE, y: 0 }, view)
  const bottomRight = toWorld({ x: width, y: height - RULER_SIZE }, view)
  const columns = gridLines(topLeft.x, bottomRight.x, step)
  const rows = gridLines(topLeft.y, bottomRight.y, step)

  context.lineWidth = 1
  context.strokeStyle = css(canvas, '--border')
  context.beginPath()
  for (const x of columns) {
    const screen = Math.round(toScreen({ x, y: 0 }, view).x) + 0.5
    context.moveTo(screen, 0)
    context.lineTo(screen, height - RULER_SIZE)
  }
  for (const y of rows) {
    const screen = Math.round(toScreen({ x: 0, y }, view).y) + 0.5
    context.moveTo(RULER_SIZE, screen)
    context.lineTo(width, screen)
  }
  context.stroke()

  const origin = toScreen({ x: 0, y: 0 }, view)
  context.strokeStyle = css(canvas, '--ps-border-control')
  context.beginPath()
  context.moveTo(Math.round(origin.x) + 0.5, 0)
  context.lineTo(Math.round(origin.x) + 0.5, height - RULER_SIZE)
  context.moveTo(RULER_SIZE, Math.round(origin.y) + 0.5)
  context.lineTo(width, Math.round(origin.y) + 0.5)
  context.stroke()

  // Rulers sit on top of the points, so `drawRulers` paints them afterwards.
  return { columns, rows }
}

function drawRulers(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  { view, plane, width, height }: DrawOptions,
  columns: number[],
  rows: number[],
) {
  context.fillStyle = css(canvas, '--card')
  context.fillRect(0, 0, RULER_SIZE, height)
  context.fillRect(0, height - RULER_SIZE, width, RULER_SIZE)

  context.fillStyle = css(canvas, '--ps-text-tertiary')
  context.font = "11px 'Geist Mono Variable', monospace"
  context.textBaseline = 'middle'
  context.textAlign = 'center'
  for (const x of columns) {
    const screen = toScreen({ x, y: 0 }, view).x
    if (screen > RULER_SIZE + 16) {
      context.fillText(formatUnits(x), screen, height - RULER_SIZE / 2)
    }
  }
  for (const y of rows) {
    const screen = toScreen({ x: 0, y }, view).y
    context.save()
    context.translate(RULER_SIZE / 2, screen)
    context.rotate(-Math.PI / 2)
    context.fillText(formatUnits(plane === 'xy' ? -y : y), 0, 0)
    context.restore()
  }
}

export function drawSpatial(canvas: HTMLCanvasElement, options: DrawOptions) {
  const { entities, points, view, showLinks, selectedKey, types, width, height } = options
  const ratio = window.devicePixelRatio || 1
  canvas.width = width * ratio
  canvas.height = height * ratio
  const context = canvas.getContext('2d')
  if (!context) {
    return
  }
  context.scale(ratio, ratio)
  context.clearRect(0, 0, width, height)
  const { columns, rows } = drawGrid(context, canvas, options)

  const screens = points.map((point) => toScreen(point, view))
  const visible = screens.flatMap((screen, index) =>
    screen.x >= RULER_SIZE && screen.x <= width && screen.y >= 0 && screen.y <= height - RULER_SIZE
      ? [index]
      : [],
  )

  if (showLinks) {
    const byKey = new Map(entities.map((entity, i) => [entity.key, i]))
    context.strokeStyle = css(canvas, '--ps-border-control')
    context.globalAlpha = 0.5
    context.beginPath()
    entities.forEach(({ parentKey }, i) => {
      const parent = parentKey === undefined ? undefined : byKey.get(parentKey)
      if (parent === undefined) return
      context.moveTo(screens[parent].x, screens[parent].y)
      context.lineTo(screens[i].x, screens[i].y)
    })
    context.stroke()
    context.globalAlpha = 1
  }

  const radius = visible.length > CROWDED ? SMALL_NODE : LARGE_NODE
  const groups = new Map<string, number[]>()
  for (const index of visible) {
    const label = types?.labels.get(entities[index].key)
    const color = label === undefined ? DEFAULT_COLOR : categoryColor(types?.legend ?? [], label)
    const group = groups.get(color)
    if (group) {
      group.push(index)
    } else {
      groups.set(color, [index])
    }
  }
  for (const [color, indexes] of groups) {
    context.fillStyle = css(canvas, color)
    context.beginPath()
    for (const index of indexes) {
      const { x, y } = screens[index]
      context.moveTo(x + radius, y)
      context.arc(x, y, radius, 0, Math.PI * 2)
    }
    context.fill()
  }

  const selected = entities.findIndex(({ key }) => key === selectedKey)
  if (selected !== -1) {
    const { x, y } = screens[selected]
    context.strokeStyle = css(canvas, '--primary')
    context.lineWidth = 2
    context.beginPath()
    context.arc(x, y, radius + 4, 0, Math.PI * 2)
    context.stroke()
  }

  const named = visible.flatMap((index) => {
    const { name } = entities[index]
    return name ? [{ index, name, screen: screens[index] }] : []
  })
  const first = named.filter(({ index }) => index === selected)
  const labels = placeLabels(
    [...first, ...named.filter(({ index }) => index !== selected)],
    width,
    height - RULER_SIZE,
  )
  context.font = "11px 'Geist Mono Variable', monospace"
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.fillStyle = css(canvas, '--foreground')
  // Names appear as zooming in leaves few enough to read. Those that would collide stay hidden.
  const readable = named.length <= MAX_NAMED
  for (const { index, x, y } of labels) {
    if (readable || index === selected) {
      context.fillText(entities[index].name ?? '', x, y + 8)
    }
  }

  drawRulers(context, canvas, options, columns, rows)
}
