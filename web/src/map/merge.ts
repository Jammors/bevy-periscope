import type { Point } from '@/map/spatial'

/** Several points that fall in one cell of the screen, drawn as one marker. */
export type MergedMarker = { x: number; y: number; count: number; color: string }

export type Merged = {
  /** Points alone in their cell, drawn as they are. */
  singles: number[]
  markers: MergedMarker[]
  /** Finds the marker under a point on screen, if there is one. */
  markerAt: (at: Point) => MergedMarker | undefined
}

/**
 * Merges points that would cover each other: those in the same `cell`-sized square of a
 * `width` by `height` screen become one marker at their average position, in the colour most
 * of them have. Zoomed out on 250,000 points, this leaves a few thousand things to draw.
 *
 * The cells are a plain grid of arrays, since it runs on every frame of a drag: keyed by a
 * map instead, it took about 35ms a frame at 250,000 points.
 */
export function mergeOnScreen(
  screens: Point[],
  visible: number[],
  colorOf: (index: number) => string,
  cell: number,
  width: number,
  height: number,
): Merged {
  const columns = Math.max(1, Math.ceil(width / cell) + 1)
  const rows = Math.max(1, Math.ceil(height / cell) + 1)
  const cellIndex = (x: number, y: number) => {
    const column = Math.min(columns - 1, Math.max(0, Math.floor(x / cell)))
    const row = Math.min(rows - 1, Math.max(0, Math.floor(y / cell)))
    return row * columns + column
  }

  // A few colours at most, so each gets a slot to count per cell.
  const slots = new Map<string, number>()
  const colorNames: string[] = []
  const slotOf = new Int32Array(visible.length)
  visible.forEach((index, i) => {
    const color = colorOf(index)
    let slot = slots.get(color)
    if (slot === undefined) {
      slot = colorNames.length
      slots.set(color, slot)
      colorNames.push(color)
    }
    slotOf[i] = slot
  })

  const cells = columns * rows
  const counts = new Int32Array(cells)
  const first = new Int32Array(cells).fill(-1)
  const sumX = new Float64Array(cells)
  const sumY = new Float64Array(cells)
  const colorCounts = new Int32Array(cells * colorNames.length)
  visible.forEach((index, i) => {
    const { x, y } = screens[index]
    const at = cellIndex(x, y)
    if (counts[at] === 0) first[at] = index
    counts[at]++
    sumX[at] += x
    sumY[at] += y
    colorCounts[at * colorNames.length + slotOf[i]]++
  })

  const singles: number[] = []
  const markers: MergedMarker[] = []
  const markerOf = new Int32Array(cells).fill(-1)
  for (let at = 0; at < cells; at++) {
    const count = counts[at]
    if (count === 0) continue
    if (count === 1) {
      singles.push(first[at])
      continue
    }
    let best = 0
    for (let slot = 1; slot < colorNames.length; slot++) {
      if (colorCounts[at * colorNames.length + slot] > colorCounts[at * colorNames.length + best]) best = slot
    }
    markerOf[at] = markers.length
    markers.push({ x: sumX[at] / count, y: sumY[at] / count, count, color: colorNames[best] })
  }
  return {
    singles,
    markers,
    markerAt: ({ x, y }) => {
      if (x < 0 || y < 0 || x > width || y > height) return undefined
      const marker = markerOf[cellIndex(x, y)]
      return marker === -1 ? undefined : markers[marker]
    },
  }
}
