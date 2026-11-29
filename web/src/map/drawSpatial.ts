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
import { type MergedMarker, mergeOnScreen } from '@/map/merge'

export const RULER_SIZE = 24

const LARGE_NODE = 7
const SMALL_NODE = 3.5
/** Beyond this many on screen, smaller nodes stop them merging into a blob. */
const CROWDED = 4000
/** With more names than this on screen, labels would only add noise. */
const MAX_NAMED = 90
/** Above this many on screen, only the selected node pulses. */
export const PULSE_LIMIT = 1500
/** A ring's radius in pixels as it starts, and how far it grows. */
export const RING_START = 8
export const RING_GROWTH = 16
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
export const OTHER_COLOR = '--ps-text-tertiary'
const DEFAULT_COLOR = '--ps-category-1'

export function categoryColor(legend: TypeMap['legend'], label: string) {
  if (label === OTHER_CATEGORY) {
    return OTHER_COLOR
  }
  const index = legend.findIndex((entry) => entry.label === label)
  return CATEGORY_COLORS[index] ?? OTHER_COLOR
}

/** The colour of an entity's node, as a CSS variable. */
export function nodeColor(types: TypeMap | undefined, key: string) {
  const label = types?.labels.get(key)
  return label === undefined ? DEFAULT_COLOR : categoryColor(types?.legend ?? [], label)
}

export type DrawOptions = {
  entities: SpatialEntity[]
  points: Point[]
  /** From `parentIndexes`, kept apart because panning and zooming redraw so often. */
  parents: number[]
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

/** A CSS colour as the canvas would paint it, packed as one pixel of `ImageData`. */
function pixelColor(color: string, alpha = 1) {
  const swatch = document.createElement('canvas')
  swatch.width = 1
  swatch.height = 1
  const context = swatch.getContext('2d', { willReadFrequently: true })
  if (!context) return 0
  context.globalAlpha = alpha
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  return new Uint32Array(context.getImageData(0, 0, 1, 1).data.buffer)[0]
}

let cachedLayer: { layer: HTMLCanvasElement; image: ImageData } | undefined

/** A canvas and pixels the size of the map, kept between frames so a drag doesn't make new ones. */
function pixelLayer(width: number, height: number) {
  if (!cachedLayer || cachedLayer.image.width !== width || cachedLayer.image.height !== height) {
    const layer = document.createElement('canvas')
    layer.width = width
    layer.height = height
    cachedLayer = { layer, image: new ImageData(width, height) }
  }
  return cachedLayer
}

/** How much larger than a point a merged marker is, and its ring's width, in pixels. */
const MERGED_EXTRA = 1.5
const MERGED_RING = 1

/** On a crowded map, links are drawn once per pair of these squares, a few points wide. */
const LINK_CELL = 28

/**
 * The parent links to draw on a crowded map: one between any two `LINK_CELL` squares,
 * however many points link them, and none inside one square. At 250,000 points, drawing every
 * link took about 100ms a frame while dragging, for a web too dense to tell lines apart.
 */
function linkSegments(parents: number[], screens: Point[], width: number, height: number) {
  const columns = Math.ceil(width / LINK_CELL) + 1
  const rows = Math.ceil(height / LINK_CELL) + 1
  const squareAt = ({ x, y }: Point) =>
    x < 0 || y < 0 || x > width || y > height ? -1 : Math.floor(y / LINK_CELL) * columns + Math.floor(x / LINK_CELL)
  const cells = columns * rows
  const segments: [Point, Point][] = []
  const drawn = new Set<number>()
  parents.forEach((parent, i) => {
    if (parent === -1) return
    const from = squareAt(screens[parent])
    const to = squareAt(screens[i])
    // A link with an end off screen is drawn as it is.
    if (from !== -1 && to !== -1) {
      if (from === to) return
      const pair = from * cells + to
      if (drawn.has(pair)) return
      drawn.add(pair)
    }
    segments.push([screens[parent], screens[i]])
  })
  return segments
}

/** How strongly parent links show, over what's behind them. */
const LINK_ALPHA = 0.5

/**
 * Writes a one-pixel line into `pixels`, cut to the plot first (Liang–Barsky), so a link
 * to a point far off screen costs only the part that shows.
 */
function paintLine(
  pixels: Uint32Array,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  left: number,
  bottom: number,
  value: number,
) {
  const dx = x1 - x0
  const dy = y1 - y0
  let start = 0
  let end = 1
  const edges: [number, number][] = [
    [-dx, x0 - left],
    [dx, width - 1 - x0],
    [-dy, y0],
    [dy, bottom - 1 - y0],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return
    } else {
      const t = q / p
      if (p < 0) start = Math.max(start, t)
      else end = Math.min(end, t)
      if (start > end) return
    }
  }
  const ax = x0 + start * dx
  const ay = y0 + start * dy
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * (end - start)))
  const sx = (dx * (end - start)) / steps
  const sy = (dy * (end - start)) / steps
  for (let step = 0, x = ax, y = ay; step <= steps; step++, x += sx, y += sy) {
    pixels[Math.round(y) * width + Math.round(x)] = value
  }
}

/**
 * Paints crowded nodes as squares into a layer of pixels, then lays it over the canvas. Nodes this small look
 * the same as circles, and at 250,000 nodes one path of squares took 760ms to fill, where
 * writing the pixels takes a few.
 */
function paintSquares(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  groups: Map<string, number[]>,
  screens: Point[],
  radius: number,
  ratio: number,
  links?: { segments: [Point, Point][]; color: string },
  merged?: { markers: MergedMarker[]; ring: string },
) {
  const { width, height } = canvas
  const { layer, image } = pixelLayer(width, height)
  const pixels = new Uint32Array(image.data.buffer)
  pixels.fill(0)
  const size = Math.max(1, Math.round(radius * 2 * ratio))
  // Kept clear of the rulers, which are drawn over this afterwards.
  const left = Math.round(RULER_SIZE * ratio)
  const bottom = height - Math.round(RULER_SIZE * ratio)
  if (links) {
    const value = pixelColor(links.color, LINK_ALPHA)
    for (const [from, to] of links.segments) {
      paintLine(pixels, width, from.x * ratio, from.y * ratio, to.x * ratio, to.y * ratio, left, bottom, value)
    }
  }
  const square = (x: number, y: number, half: number, value: number) => {
    const startX = Math.round((x - half) * ratio)
    const startY = Math.round((y - half) * ratio)
    const side = Math.max(1, Math.round(half * 2 * ratio))
    const x0 = Math.max(left, startX)
    const y0 = Math.max(0, startY)
    const x1 = Math.min(width, startX + side)
    const y1 = Math.min(bottom, startY + side)
    for (let row = y0; row < y1; row++) {
      const end = row * width + x1
      for (let at = row * width + x0; at < end; at++) pixels[at] = value
    }
  }
  for (const [color, indexes] of groups) {
    const value = pixelColor(css(canvas, color))
    for (const index of indexes) {
      const { x, y } = screens[index]
      const startX = Math.round((x - radius) * ratio)
      const startY = Math.round((y - radius) * ratio)
      const x0 = Math.max(left, startX)
      const y0 = Math.max(0, startY)
      const x1 = Math.min(width, startX + size)
      const y1 = Math.min(bottom, startY + size)
      // A plain loop: a typed array's fill() per row cost more than the writes it made.
      for (let row = y0; row < y1; row++) {
        const end = row * width + x1
        for (let at = row * width + x0; at < end; at++) pixels[at] = value
      }
    }
  }
  if (merged) {
    // Larger than a point and ringed, so a marker reads as more than one.
    const ring = pixelColor(merged.ring)
    const values = new Map<string, number>()
    for (const { x, y, color } of merged.markers) {
      let value = values.get(color)
      if (value === undefined) {
        value = pixelColor(css(canvas, color))
        values.set(color, value)
      }
      square(x, y, radius + MERGED_EXTRA, ring)
      square(x, y, radius + MERGED_EXTRA - MERGED_RING, value)
    }
  }
  // Laid over what's drawn, rather than read back and written again: reading a 2x canvas
  // back from the GPU cost about 10ms a frame while dragging.
  layer.getContext('2d')?.putImageData(image, 0, 0)
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.drawImage(layer, 0, 0)
  context.restore()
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

export type PulseOptions = Pick<
  DrawOptions,
  'entities' | 'points' | 'view' | 'selectedKey' | 'types' | 'width' | 'height'
> & { spread: number; opacity: number }

/** Draws the rings around nodes on their own canvas, so the map itself isn't redrawn. */
type OnScreen = { x: number; y: number; index: number }[]
let lastOnScreen: { points: Point[]; view: View; width: number; height: number; screens: OnScreen } | undefined

/**
 * The points inside the plot, with their screen positions. The pulse redraws every frame,
 * and working this out for 250,000 points each time kept the page busy, so it's kept until
 * the points or the view change.
 */
function onScreen(points: Point[], view: View, width: number, height: number) {
  const last = lastOnScreen
  if (last && last.points === points && last.view === view && last.width === width && last.height === height) {
    return last.screens
  }
  const screens: OnScreen = []
  points.forEach((point, index) => {
    const { x, y } = toScreen(point, view)
    if (x >= RULER_SIZE && x <= width && y >= 0 && y <= height - RULER_SIZE) screens.push({ x, y, index })
  })
  lastOnScreen = { points, view, width, height, screens }
  return screens
}

export function drawPulse(canvas: HTMLCanvasElement, options: PulseOptions) {
  const { entities, points, view, selectedKey, types, width, height, spread, opacity } = options
  const context = canvas.getContext('2d')
  if (!context) {
    return
  }
  const ratio = window.devicePixelRatio || 1
  if (canvas.width !== width * ratio) canvas.width = width * ratio
  if (canvas.height !== height * ratio) canvas.height = height * ratio
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)

  const screens = onScreen(points, view, width, height)
  const everyNode = screens.length <= PULSE_LIMIT
  if (!everyNode && selectedKey === undefined) {
    return
  }
  const radius = RING_START + spread * RING_GROWTH
  context.lineWidth = 1
  context.globalAlpha = opacity
  for (const { x, y, index } of screens) {
    const { key } = entities[index]
    const selected = key === selectedKey
    if (everyNode || selected) {
      context.strokeStyle = css(canvas, selected ? '--primary' : nodeColor(types, key))
      context.beginPath()
      context.arc(x, y, radius, 0, Math.PI * 2)
      context.stroke()
    }
  }
}

/** What a drawing merged, so the view can find a marker under the pointer. */
export type Drawn = { markerAt?: (at: Point) => MergedMarker | undefined }

export function drawSpatial(canvas: HTMLCanvasElement, options: DrawOptions): Drawn {
  const { entities, points, parents, view, showLinks, selectedKey, types, width, height } = options
  const ratio = window.devicePixelRatio || 1
  canvas.width = width * ratio
  canvas.height = height * ratio
  const context = canvas.getContext('2d')
  if (!context) {
    return {}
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

  const crowded = visible.length > CROWDED
  // A crowded map's links are written as pixels with its nodes. Stroked as one path, 50,000
  // links took 600ms at a 2x pixel ratio, which made dragging the map stall.
  if (showLinks && !crowded) {
    context.strokeStyle = css(canvas, '--ps-border-control')
    context.globalAlpha = LINK_ALPHA
    context.beginPath()
    parents.forEach((parent, i) => {
      if (parent === -1) return
      context.moveTo(screens[parent].x, screens[parent].y)
      context.lineTo(screens[i].x, screens[i].y)
    })
    context.stroke()
    context.globalAlpha = 1
  }

  const radius = crowded ? SMALL_NODE : LARGE_NODE
  const colorOf = (index: number) => nodeColor(types, entities[index].key)
  // A crowded map merges points that would cover each other into one marker, so a redraw
  // paints a few thousand things instead of every point. At 250,000 points and a 2x pixel
  // ratio, painting every one took about 130ms a frame while dragging.
  const merged = crowded ? mergeOnScreen(screens, visible, colorOf, radius * 2, width, height) : undefined
  const groups = new Map<string, number[]>()
  for (const index of merged?.singles ?? visible) {
    const color = colorOf(index)
    const group = groups.get(color)
    if (group) {
      group.push(index)
    } else {
      groups.set(color, [index])
    }
  }
  if (merged) {
    const links = showLinks
      ? { segments: linkSegments(parents, screens, width, height), color: css(canvas, '--ps-border-control') }
      : undefined
    const markers = { markers: merged.markers, ring: css(canvas, '--background') }
    paintSquares(context, canvas, groups, screens, radius, ratio, links, markers)
  } else {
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
  }

  const selected = selectedKey === undefined ? -1 : entities.findIndex(({ key }) => key === selectedKey)
  if (selected !== -1) {
    const { x, y } = screens[selected]
    // Hollow, so the selection stands apart from the filled nodes around it.
    context.fillStyle = css(canvas, '--background')
    context.strokeStyle = css(canvas, '--primary')
    context.lineWidth = 2
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
    context.stroke()
  }

  // Names appear as zooming in leaves few enough to read. Those that would collide stay hidden.
  // Counted first, stopping past the limit, since listing every named point on a crowded map
  // made thousands of objects each frame of a drag only to throw them away.
  let namedCount = 0
  for (const index of visible) {
    if (entities[index].name && ++namedCount > MAX_NAMED) break
  }
  const readable = namedCount <= MAX_NAMED
  const label = (index: number) => {
    const { name } = entities[index]
    return name ? [{ index, name, screen: screens[index] }] : []
  }
  const inView = (index: number) => {
    const { x, y } = screens[index]
    return x >= RULER_SIZE && x <= width && y >= 0 && y <= height - RULER_SIZE
  }
  // Past the limit, only the selected point is named, when it's in view.
  const named = readable ? visible.flatMap(label) : selected !== -1 && inView(selected) ? label(selected) : []
  const first = named.filter(({ index }) => index === selected)
  const rest = readable ? named.filter(({ index }) => index !== selected) : []
  const labels = placeLabels([...first, ...rest], width, height - RULER_SIZE)
  context.font = "11px 'Geist Mono Variable', monospace"
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.fillStyle = css(canvas, '--foreground')
  for (const { index, x, y } of labels) {
    context.fillText(entities[index].name ?? '', x, y + 8)
  }

  drawRulers(context, canvas, options, columns, rows)
  return { markerAt: merged?.markerAt }
}
