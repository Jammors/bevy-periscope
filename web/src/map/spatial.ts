import type { BrpClient } from '@/brp/client'
import type { EntityId, QueryRow } from '@/brp/world'
import { NAME_COMPONENT, queriesInFlight } from '@/brp/world'
import { type PositionSource, readPoint, type Vector3 } from '@/map/positionSource'
import { readField } from '@/query/model'
import { componentTypes, isEngineCrate, type Registry, shortName } from '@/schema/registry'

const CHILD_OF = 'bevy_ecs::hierarchy::ChildOf'

export type Plane = 'xy' | 'xz'

export type SpatialEntity = {
  key: string
  id: EntityId
  name?: string
  parentKey?: string
  position: Vector3
}

export type Spatial = { entities: SpatialEntity[]; durationMs: number }

/** Which entities a map shows, by components they must have and must not have. */
export type EntityFilter = { with: string[]; without: string[] }

export const NO_FILTER: EntityFilter = { with: [], without: [] }

/** The URL keeps full type paths, which never contain a `|`. */
export function parseTypeList(param: string | undefined) {
  return param ? param.split('|').filter(Boolean) : []
}

export function formatTypeList(types: string[]) {
  return types.length > 0 ? types.join('|') : undefined
}

/** BRP's query filter, left out when empty so a plain map sends the query it always did. */
function queryFilter(filter: EntityFilter, required: string[] = []) {
  const all = { with: [...required, ...filter.with], without: filter.without }
  return all.with.length + all.without.length > 0 ? { filter: all } : {}
}

export type Point = { x: number; y: number }
export type View = { scale: number; offsetX: number; offsetY: number }

export async function listSpatial(
  client: BrpClient,
  source: PositionSource,
  filter = NO_FILTER,
): Promise<Spatial> {
  const started = performance.now()
  const rows = await client.call<QueryRow[]>('world.query', {
    data: { components: [source.component], option: [NAME_COMPONENT, CHILD_OF] },
    ...queryFilter(filter),
  })
  const durationMs = performance.now() - started

  const entities = rows.flatMap((row): SpatialEntity[] => {
    const position = readPoint(readField(row, source))
    if (!position) {
      return []
    }
    const name = row.components[NAME_COMPONENT]
    const parent = row.components[CHILD_OF]
    return [
      {
        key: String(row.entity),
        id: row.entity,
        position,
        ...(typeof name === 'string' && { name }),
        ...(parent !== undefined && { parentKey: String(parent) }),
      },
    ]
  })
  return { entities, durationMs }
}

function bounds(values: number[]) {
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return [min, max]
}

function spread(entities: SpatialEntity[], axis: number) {
  const [min, max] = bounds(entities.map(({ position }) => position[axis]))
  return entities.length === 0 ? 0 : max - min
}

/** Picks the top-down plane: flat 2D worlds use XY, and 3D ground planes use XZ. */
export function bestPlane(entities: SpatialEntity[]): Plane {
  return spread(entities, 1) >= spread(entities, 2) ? 'xy' : 'xz'
}

/** Screen Y grows downwards, so world Y is flipped. Z already points towards the viewer. */
export function project({ position: [x, y, z] }: SpatialEntity, plane: Plane): Point {
  return plane === 'xy' ? { x, y: -y } : { x, y: z }
}

export function fitView(points: Point[], width: number, height: number, padding = 32): View {
  if (points.length === 0) {
    return { scale: 1, offsetX: width / 2, offsetY: height / 2 }
  }
  const [minX, maxX] = bounds(points.map(({ x }) => x))
  const [minY, maxY] = bounds(points.map(({ y }) => y))
  const worldWidth = Math.max(maxX - minX, 1)
  const worldHeight = Math.max(maxY - minY, 1)
  const scale = Math.min((width - padding * 2) / worldWidth, (height - padding * 2) / worldHeight)
  return {
    scale,
    offsetX: width / 2 - ((minX + maxX) / 2) * scale,
    offsetY: height / 2 - ((minY + maxY) / 2) * scale,
  }
}

export function toScreen({ x, y }: Point, view: View): Point {
  return { x: x * view.scale + view.offsetX, y: y * view.scale + view.offsetY }
}

/** Zooms around a screen point, so what is under the cursor stays there. */
export function zoomAt(view: View, factor: number, at: Point): View {
  return {
    scale: view.scale * factor,
    offsetX: at.x - (at.x - view.offsetX) * factor,
    offsetY: at.y - (at.y - view.offsetY) * factor,
  }
}

/** The index of the closest point on screen within `radius`, if any. */
export function nearestPoint(points: Point[], view: View, at: Point, radius = 16) {
  let best = -1
  let bestDistance = radius * radius
  for (let i = 0; i < points.length; i += 1) {
    const dx = points[i].x * view.scale + view.offsetX - at.x
    const dy = points[i].y * view.scale + view.offsetY - at.y
    const distance = dx * dx + dy * dy
    if (distance <= bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return best === -1 ? undefined : best
}

/** Each entity's parent as an index into `entities`, or -1 if it has none on the map. */
export function parentIndexes(entities: SpatialEntity[]) {
  const byKey = new Map(entities.map((entity, i) => [entity.key, i]))
  return entities.map(({ parentKey }) =>
    parentKey === undefined ? -1 : (byKey.get(parentKey) ?? -1),
  )
}

export function toWorld({ x, y }: Point, view: View): Point {
  return { x: (x - view.offsetX) / view.scale, y: (y - view.offsetY) / view.scale }
}

/** Grid spacing in world units: the first of 1, 2 or 5 x 10^n at least `minPixels` wide. */
export function gridStep(scale: number, minPixels = 80) {
  const target = minPixels / scale
  const magnitude = 10 ** Math.floor(Math.log10(target))
  const multiple = [1, 2, 5, 10].find((candidate) => candidate * magnitude >= target) ?? 10
  return multiple * magnitude
}

/** Every multiple of `step` from `min` to `max`. */
export function gridLines(min: number, max: number, step: number) {
  const lines: number[] = []
  for (let line = Math.ceil(min / step); line <= Math.floor(max / step); line += 1) {
    // Multiplying each time avoids drift from adding a fractional step.
    lines.push(line * step)
  }
  return lines
}

/** Shows a world distance without floating-point noise such as 0.30000000000000004. */
export function formatUnits(value: number) {
  return String(Number(value.toPrecision(6)))
}

/** World coordinates for display. Y was flipped for the screen, so it flips back. */
export function worldCoordinates(point: Point, plane: Plane) {
  return plane === 'xy'
    ? { first: 'x', firstValue: point.x, second: 'y', secondValue: -point.y }
    : { first: 'x', firstValue: point.x, second: 'z', secondValue: point.y }
}

type LabelBox = { index: number; x: number; y: number; width: number; height: number }

const LABEL_HEIGHT = 16
const LABEL_CHAR_WIDTH = 7
const MAX_LABELS = 60

/**
 * Picks which names fit on screen, so labels appear as the view zooms in and
 * never overlap. Earlier entries in `order` win, so the selection goes first.
 */
export function placeLabels(
  order: { index: number; name: string; screen: Point }[],
  width: number,
  height: number,
) {
  const placed: LabelBox[] = []
  for (const { index, name, screen } of order) {
    const box = {
      index,
      x: screen.x + 11,
      y: screen.y - LABEL_HEIGHT / 2,
      width: name.length * LABEL_CHAR_WIDTH,
      height: LABEL_HEIGHT,
    }
    const onScreen = box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height
    const clear = placed.every(
      (other) =>
        box.x + box.width < other.x ||
        other.x + other.width < box.x ||
        box.y + box.height < other.y ||
        other.y + other.height < box.y,
    )
    if (onScreen && clear) {
      placed.push(box)
      if (placed.length >= MAX_LABELS) break
    }
  }
  return placed
}

/** The entities left once the legend's hidden types are taken out. */
export function withoutHidden(entities: SpatialEntity[], types: TypeMap | undefined, hidden: string[]) {
  if (!types || hidden.length === 0) {
    return entities
  }
  return entities.filter(({ key }) => !hidden.includes(types.labels.get(key) ?? OTHER_CATEGORY))
}

/** Adds a label to a list, or takes it out if it's there. */
export function toggled(labels: string[], label: string) {
  return labels.includes(label) ? labels.filter((item) => item !== label) : [...labels, label]
}

export type EmptyReason = 'filtered' | 'hidden' | 'none'

/**
 * Why a map with nothing on it is empty: the filter, the legend, or nothing to plot.
 * `loaded` counts the entities the query returned and `shown` those the legend left.
 */
export function emptyReason(loaded: number, shown: number, filter: EntityFilter): EmptyReason {
  if (loaded > 0) {
    return shown === 0 ? 'hidden' : 'none'
  }
  return filter.with.length + filter.without.length > 0 ? 'filtered' : 'none'
}

/** What to say when the filter or the legend has hidden everything, if that's why a map is empty. */
export function hiddenMessage(reason: EmptyReason) {
  if (reason === 'filtered') {
    return {
      title: 'No entities match',
      body: 'Nothing with a position has the components chosen under Show. Remove one to see more.',
    }
  }
  if (reason === 'hidden') {
    return { title: 'Every type is hidden', body: 'Click a type in the legend to show it again.' }
  }
  return undefined
}

/** Finds entities by name or printed ID, with exact names first. */
export function searchEntities(entities: SpatialEntity[], search: string, limit = 8) {
  const text = search.trim().toLowerCase()
  if (text === '') {
    return []
  }
  const matches = entities.filter(({ name }) => name?.toLowerCase().includes(text))
  const rank = (entity: SpatialEntity) => Number(entity.name?.toLowerCase() !== text)
  return matches
    .toSorted((a, b) => rank(a) - rank(b) || (a.name ?? '').length - (b.name ?? '').length)
    .slice(0, limit)
}

/** Centres a point, zooming in at least far enough for names to show. */
export function focusView(point: Point, view: View, width: number, height: number, minScale = 1) {
  const scale = Math.max(view.scale, minScale)
  return {
    scale,
    offsetX: width / 2 - point.x * scale,
    offsetY: height / 2 - point.y * scale,
  }
}

/** Above this many entities, loading types could stall the app, so it waits to be asked. */
export const AUTO_TYPE_LIMIT = 20_000
const MAX_CATEGORIES = 7
export const OTHER_CATEGORY = 'Other'

export type TypeMap = { labels: Map<string, string>; legend: { label: string; count: number }[] }

/**
 * Reads which of the app's own components each entity has. Each type gets its own query that
 * returns only the entities with it. One query asking every entity about every type sent
 * mostly `false`, and took three times as long, stalling the app as long, at 50,000 entities.
 */
export async function listEntityTypes(
  client: BrpClient,
  registry: Registry,
  component: string,
  filter = NO_FILTER,
  /** Roughly how many entities are plotted, to pace the queries so the app doesn't stall. */
  entities = 0,
) {
  const own = componentTypes(registry)
    .map(({ typePath }) => typePath)
    .filter((typePath) => !isEngineCrate(typePath.split('::')[0]))
  const [plotted, ...matches] = await client.callAll<QueryRow[]>(
    'world.query',
    [
      { data: {}, ...queryFilter(filter, [component]) },
      ...own.map((typePath) => ({ data: {}, ...queryFilter(filter, [component, typePath]) })),
    ],
    undefined,
    queriesInFlight(entities),
  )
  if (!plotted.ok) {
    throw plotted.error
  }
  const holders = new Map<string, string[]>()
  matches.forEach((result, i) => {
    if (result.ok) holders.set(own[i], result.value.map(({ entity }) => String(entity)))
  })
  return categorize(
    plotted.value.map(({ entity }) => String(entity)),
    holders,
    registry,
  )
}

/**
 * Labels each plotted entity by its rarest component, so unusual entities stand out.
 * `holders` lists the entities that have each component. Going from the rarest component
 * to the most common, each entity takes the first that it has. At 50,000 entities that is
 * about four times quicker than sorting every entity's components.
 */
export function categorize(plotted: string[], holders: Map<string, string[]>, registry: Registry): TypeMap {
  const onMap = new Set(plotted)
  const types = [...holders]
    .map(([typePath, keys]) => ({ typePath, keys: keys.filter((key) => onMap.has(key)) }))
    .toSorted((a, b) => a.keys.length - b.keys.length || a.typePath.localeCompare(b.typePath))

  const rarest = new Map<string, string>()
  const totals = new Map<string, number>()
  for (const { typePath, keys } of types) {
    const label = shortName(registry, typePath)
    for (const key of keys) {
      if (!rarest.has(key)) {
        rarest.set(key, label)
        totals.set(label, (totals.get(label) ?? 0) + 1)
      }
    }
  }
  for (const key of plotted) {
    if (!rarest.has(key)) {
      rarest.set(key, OTHER_CATEGORY)
      totals.set(OTHER_CATEGORY, (totals.get(OTHER_CATEGORY) ?? 0) + 1)
    }
  }

  const ranked = [...totals]
    .filter(([label]) => label !== OTHER_CATEGORY)
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const kept = new Set(ranked.slice(0, MAX_CATEGORIES).map(([label]) => label))
  const labels = new Map<string, string>()
  const legend = new Map<string, number>()
  for (const [key, label] of rarest) {
    const shown = kept.has(label) ? label : OTHER_CATEGORY
    labels.set(key, shown)
    legend.set(shown, (legend.get(shown) ?? 0) + 1)
  }
  return {
    labels,
    legend: [...legend]
      .map(([label, count]) => ({ label, count }))
      .toSorted(
        (a, b) =>
          Number(a.label === OTHER_CATEGORY) - Number(b.label === OTHER_CATEGORY) ||
          b.count - a.count ||
          a.label.localeCompare(b.label),
      ),
  }
}
