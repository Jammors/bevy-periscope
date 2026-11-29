import type { BrpClient, CallResult } from '@/brp/client'
import {
  countMatching,
  MAX_SAMPLES,
  type QueryParams,
  readInParts,
  sampleComponents,
  SPLIT_ROWS,
} from '@/brp/parts'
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

/**
 * `complete` is false while a large world's positions are still arriving in parts, and
 * `named` while its names and parent links are. `total` counts every entity with a position
 * component, and `truncated` says the read stopped at its budget before all of them.
 * `ownOnly` says it read only entities with one of the app's own components.
 */
export type Spatial = {
  entities: SpatialEntity[]
  durationMs: number
  complete: boolean
  named: boolean
  total: number
  truncated: boolean
  ownOnly: boolean
}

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

/** The shortest time between reports of a large world arriving in parts. */
const REPORT_EVERY_MS = 750

/**
 * Above this many entities, Spatial reads about this many and offers the rest. At 250,000
 * entities, reading every position took 3.7s, and the app paused for 220ms more than once.
 */
export const SPATIAL_BUDGET = 50_000

/** The app's own component types, leaving out Bevy's and other engine crates'. */
export function ownComponents(registry: Registry) {
  return componentTypes(registry)
    .map(({ typePath }) => typePath)
    .filter((typePath) => !isEngineCrate(typePath.split('::')[0]))
}

/**
 * A budget only applies to a world this many times its size. One just over it would lose a
 * quarter of its points to stop at a part's edge, to save little.
 */
const BUDGET_SLACK = 1.5

export type SpatialOptions = {
  /** Stops after about this many entities, on a world well over that size. */
  budget?: number
  /**
   * Reads names and parent links after positions, so a view that draws parts as they arrive
   * shows points sooner. A view that draws once has no use for it, and reads them together.
   */
  namesLater?: boolean
  /**
   * Plots only entities with at least one of the app's own components. `auto` does so when
   * the world is larger than `budget`, where Bevy's own entities, like a model's meshes,
   * would take up the budget.
   */
  ownOnly?: boolean | 'auto'
  /** Hears the entities read so far, on a large world read in parts. */
  onProgress?: (partial: Spatial) => void
}

export async function listSpatial(
  client: BrpClient,
  registry: Registry,
  source: PositionSource,
  filter = NO_FILTER,
  options: SpatialOptions = {},
): Promise<Spatial> {
  const { onProgress, namesLater = true } = options
  const started = performance.now()
  const toEntities = (rows: QueryRow[]) =>
    rows.flatMap((row): SpatialEntity[] => {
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

  const positions: QueryParams = { data: { components: [source.component] }, ...queryFilter(filter) }
  const total = await countMatching(client, registry, positions)
  const budget = total > (options.budget ?? Infinity) * BUDGET_SLACK ? (options.budget ?? Infinity) : Infinity
  const own = ownComponents(registry)
  // When every plotted entity must have one of your components anyway, as when positions come
  // from one, there's nothing to leave out, and the parts would only be empty queries.
  const alreadyYours = [source.component, ...filter.with].some((component) => own.includes(component))
  const ownOnly =
    own.length > 0 &&
    !alreadyYours &&
    (options.ownOnly === 'auto' ? total > budget : (options.ownOnly ?? false))
  const parts = { own: ownOnly ? own : undefined }

  // A small world is read in one query, names and all, as is any world for a view that
  // draws once. A large one is still read in parts.
  if ((total <= SPLIT_ROWS && !ownOnly) || !namesLater) {
    const read = await readInParts(
      client,
      registry,
      { data: { components: [source.component], option: [NAME_COMPONENT, CHILD_OF] }, ...queryFilter(filter) },
      { ...(ownOnly && { own }), maxRows: budget },
    )
    const entities = toEntities(read.rows)
    return {
      entities,
      durationMs: performance.now() - started,
      complete: true,
      named: true,
      total,
      truncated: !read.complete,
      ownOnly,
    }
  }

  // Positions first, then names and parent links for the same entities. Positions alone are
  // about two thirds of the data, and are all the map needs to draw.
  let entities: SpatialEntity[] = []
  let reported = -Infinity
  // Until the read says otherwise, parts may still be left.
  let truncated = true
  const read = await readInParts(client, registry, positions, {
    ...parts,
    maxRows: budget,
    onPart: (part) => {
      entities = entities.concat(toEntities(part))
      // Each report redraws the map, which at 250,000 entities blocked the page for up to
      // 250ms and slowed reading the next part, so after the first they're spaced out.
      const now = performance.now()
      if (onProgress && now - reported >= REPORT_EVERY_MS) {
        reported = now
        onProgress({ ...result(false, false), durationMs: now - started })
      }
    },
  })
  function result(complete: boolean, named: boolean): Spatial {
    return {
      entities,
      durationMs: performance.now() - started,
      complete,
      named,
      total,
      truncated,
      ownOnly,
    }
  }
  truncated = !read.complete
  onProgress?.(result(true, false))

  const details = await readInParts(
    client,
    registry,
    {
      data: { option: [NAME_COMPONENT, CHILD_OF] },
      filter: { with: [source.component, ...filter.with], without: filter.without },
    },
    { ...parts, maxParts: read.partsRead },
  )
  const byKey = new Map(details.rows.map((row) => [String(row.entity), row.components]))
  entities = entities.map((entity) => {
    const components = byKey.get(entity.key)
    const name = components?.[NAME_COMPONENT]
    const parent = components?.[CHILD_OF]
    if (typeof name !== 'string' && parent === undefined) return entity
    return {
      ...entity,
      ...(typeof name === 'string' && { name }),
      ...(parent !== undefined && { parentKey: String(parent) }),
    }
  })
  return result(true, true)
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
/** How many plotted entities to sample, on a large world, to see which types most of them have. */
const COMMON_SAMPLE = MAX_SAMPLES
export const OTHER_CATEGORY = 'Other'

export type TypeMap = { labels: Map<string, string>; legend: { label: string; count: number }[] }

/**
 * Reads which of the app's own components each entity has. Each type gets its own query that
 * returns only the entities with it. One query asking every entity about every type sent
 * mostly `false`, and took three times as long, stalling the app as long, at 50,000 entities.
 *
 * On a large world, a sample of the plotted entities shows which types most of them have.
 * For those it asks for the entities without the type instead, and takes the rest, which
 * gives the same answer from far fewer IDs. At 50,000 entities in the fixture, that sent
 * 5MB instead of 17MB.
 */
export async function listEntityTypes(
  client: BrpClient,
  registry: Registry,
  component: string,
  filter = NO_FILTER,
  /** Roughly how many entities are plotted, to pace the queries so the app doesn't stall. */
  entities = 0,
  /**
   * The entities the view plotted, when it has them. Saves reading them again, which took
   * 300ms at 250,000 entities, and labels only what is shown.
   */
  known?: EntityId[],
) {
  const own = ownComponents(registry)
  const plottedQuery = { data: {}, ...queryFilter(filter, [component]) }
  const holdersQuery = (typePath: string) => ({ data: {}, ...queryFilter(filter, [component, typePath]) })
  const inFlight = queriesInFlight(entities)

  let plotted: EntityId[]
  let matches: CallResult<QueryRow[]>[]
  const common = new Set<string>()
  if (entities <= SPLIT_ROWS) {
    const results = await client.callAll<QueryRow[]>(
      'world.query',
      [...(known ? [] : [plottedQuery]), ...own.map(holdersQuery)],
      undefined,
      inFlight,
    )
    if (known) {
      plotted = known
      matches = results
    } else {
      const [all, ...rest] = results
      if (!all.ok) throw all.error
      plotted = all.value.map(({ entity }) => entity)
      matches = rest
    }
  } else {
    plotted = known ?? (await client.call<QueryRow[]>('world.query', plottedQuery)).map(({ entity }) => entity)
    const samples = await sampleComponents(client, plotted, COMMON_SAMPLE)
    for (const typePath of own) {
      const holding = samples.filter((components) => components.includes(typePath)).length
      if (holding > samples.length / 2) common.add(typePath)
    }
    const lacking = (typePath: string) => ({
      data: {},
      filter: { with: [component, ...filter.with], without: [...filter.without, typePath] },
    })
    matches = await client.callAll<QueryRow[]>(
      'world.query',
      own.map((typePath) => (common.has(typePath) ? lacking(typePath) : holdersQuery(typePath))),
      undefined,
      inFlight,
    )
  }

  const holders = new Map<string, EntityId[]>()
  matches.forEach((result, i) => {
    if (!result.ok) return
    const ids = result.value.map(({ entity }) => entity)
    if (common.has(own[i])) {
      const without = new Set(ids)
      holders.set(own[i], plotted.filter((entity) => !without.has(entity)))
    } else {
      holders.set(own[i], ids)
    }
  })
  // Works on the IDs as BRP sent them, and turns into keys only the plotted ones at the end,
  // since a holder list can be as long as the world.
  const { labels, legend } = categorize(plotted, holders, registry)
  const keyed = new Map<string, string>()
  for (const [entity, label] of labels) keyed.set(String(entity), label)
  return { labels: keyed, legend }
}

/**
 * Labels each plotted entity by its rarest component, so unusual entities stand out.
 * `holders` lists the entities that have each component. Going from the rarest component
 * to the most common, each entity takes the first that it has. At 50,000 entities that is
 * about four times quicker than sorting every entity's components.
 */
export function categorize<K>(plotted: K[], holders: Map<string, K[]>, registry: Registry) {
  const onMap = new Set(plotted)
  const types = [...holders]
    .map(([typePath, keys]) => ({ typePath, keys: keys.filter((key) => onMap.has(key)) }))
    .toSorted((a, b) => a.keys.length - b.keys.length || a.typePath.localeCompare(b.typePath))

  const rarest = new Map<K, string>()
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
  const labels = new Map<K, string>()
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
