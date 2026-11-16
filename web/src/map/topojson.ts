/**
 * Just enough of TopoJSON to draw the bundled outlines. TopoJSON stores each border once,
 * as an arc that neighbouring shapes share, and MapLibre only reads GeoJSON.
 * See https://github.com/topojson/topojson-specification.
 */

type Position = [number, number]

/** A shape's arcs, by index. A negative index `~i` means arc `i`, reversed. */
type ArcIndexes = number[]

type TopoGeometry =
  | { type: 'Polygon'; arcs: ArcIndexes[] }
  | { type: 'MultiPolygon'; arcs: ArcIndexes[][] }
  | { type: null }

export type TopoCollection = { type: 'GeometryCollection'; geometries: TopoGeometry[] }

export type Topology = {
  type: 'Topology'
  /** Quantized positions are whole numbers, each a delta from the one before. */
  transform?: { scale: Position; translate: Position }
  arcs: Position[][]
  objects: Record<string, TopoCollection>
}

/** Every arc's positions in degrees, with any quantization undone. */
function decodeArcs({ arcs, transform }: Topology): Position[][] {
  if (!transform) {
    return arcs
  }
  const [scaleX, scaleY] = transform.scale
  const [translateX, translateY] = transform.translate
  return arcs.map((arc) => {
    let x = 0
    let y = 0
    return arc.map(([dx, dy]): Position => {
      x += dx
      y += dy
      return [x * scaleX + translateX, y * scaleY + translateY]
    })
  })
}

const arcIndex = (index: number) => (index < 0 ? ~index : index)

/** Joins arcs end to end. Each arc starts where the last one ended, so that point isn't repeated. */
function joinArcs(decoded: Position[][], indexes: ArcIndexes) {
  const line: Position[] = []
  for (const index of indexes) {
    const arc = index < 0 ? decoded[~index].toReversed() : decoded[index]
    line.push(...(line.length > 0 ? arc.slice(1) : arc))
  }
  return line
}

/** GeoJSON needs four positions in a ring, so a degenerate one repeats its first. */
function ring(decoded: Position[][], indexes: ArcIndexes) {
  const positions = joinArcs(decoded, indexes)
  while (positions.length > 0 && positions.length < 4) {
    positions.push(positions[0])
  }
  return positions
}

function toGeometry(decoded: Position[][], geometry: TopoGeometry): GeoJSON.Geometry | null {
  switch (geometry.type) {
    case 'Polygon':
      return { type: 'Polygon', coordinates: geometry.arcs.map((rings) => ring(decoded, rings)) }
    case 'MultiPolygon':
      return {
        type: 'MultiPolygon',
        coordinates: geometry.arcs.map((polygon) => polygon.map((rings) => ring(decoded, rings))),
      }
    default:
      return null
  }
}

/** A collection's shapes, as GeoJSON features. */
export function features(topology: Topology, collection: TopoCollection): GeoJSON.FeatureCollection {
  const decoded = decodeArcs(topology)
  return {
    type: 'FeatureCollection',
    features: collection.geometries.flatMap((geometry): GeoJSON.Feature[] => {
      const converted = toGeometry(decoded, geometry)
      return converted ? [{ type: 'Feature', properties: {}, geometry: converted }] : []
    }),
  }
}

function arcsOf(geometry: TopoGeometry): ArcIndexes {
  switch (geometry.type) {
    case 'Polygon':
      return geometry.arcs.flat()
    case 'MultiPolygon':
      return geometry.arcs.flat(2)
    default:
      return []
  }
}

/**
 * The arcs two different shapes share, such as the borders between countries, without
 * coastlines. Each arc is its own line, which draws the same as joining them up.
 */
export function sharedBorders(topology: Topology, collection: TopoCollection): GeoJSON.MultiLineString {
  const decoded = decodeArcs(topology)
  const users = new Map<number, Set<number>>()
  collection.geometries.forEach((geometry, shape) => {
    for (const index of arcsOf(geometry)) {
      const arc = arcIndex(index)
      users.set(arc, (users.get(arc) ?? new Set()).add(shape))
    }
  })
  const shared = [...users].filter(([, shapes]) => shapes.size > 1).map(([arc]) => arc)
  return { type: 'MultiLineString', coordinates: shared.toSorted((a, b) => a - b).map((arc) => decoded[arc]) }
}
