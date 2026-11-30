import type { BrpClient } from '@/brp/client'
import { rememberMatching } from '@/brp/parts'
import type { EntityId, QueryRow } from '@/brp/world'
import {
  type DetectedSource,
  DEFAULT_SOURCE,
  findPointPaths,
  type PositionSource,
  sourceKey,
  type Vector3,
} from '@/map/positionSource'
import type { SpatialEntity } from '@/map/spatial'
import { refName } from '@/schema/edit'
import { componentTypes, isEngineCrate, type Registry } from '@/schema/registry'

/** A source with one of these words in its name probably holds real coordinates. */
const GEOGRAPHIC_WORDS = new Set([
  'geo',
  'lat',
  'latitude',
  'lng',
  'lon',
  'long',
  'longitude',
  'wgs84',
  'coord',
  'coords',
  'coordinate',
  'coordinates',
  'location',
])

const MAX_LONGITUDE = 180
const MAX_LATITUDE = 90

export type LngLat = [number, number]

export type PlottedEntity = SpatialEntity & { lngLat: LngLat }

export type GeoPlot = {
  entities: PlottedEntity[]
  /** How many had a position that can't be a coordinate. */
  skipped: number
  collection: GeoJSON.FeatureCollection<GeoJSON.Point>
  links: GeoJSON.FeatureCollection<GeoJSON.LineString>
}

/** Reads a position as a coordinate, or nothing if it can't be one. Sources give x as longitude. */
export function toLngLat([x, y]: Vector3, swapped = false): LngLat | undefined {
  const [lng, lat] = swapped ? [y, x] : [x, y]
  return Math.abs(lng) <= MAX_LONGITUDE && Math.abs(lat) <= MAX_LATITUDE ? [lng, lat] : undefined
}

/**
 * Moves a point a full turn east or west when that brings it within half a turn of `lng`.
 * MapLibre draws a line between the numbers given, so this makes it cross the 180° line
 * instead of going the long way round the world.
 */
function nearestTurn([pointLng, lat]: LngLat, lng: number): LngLat {
  const gap = pointLng - lng
  if (gap > MAX_LONGITUDE) {
    return [pointLng - 2 * MAX_LONGITUDE, lat]
  }
  if (gap < -MAX_LONGITUDE) {
    return [pointLng + 2 * MAX_LONGITUDE, lat]
  }
  return [pointLng, lat]
}

/** Lines from each entity to its parent, for those with both on the map. */
function parentLinks(plotted: PlottedEntity[]): GeoPlot['links'] {
  const byKey = new Map(plotted.map(({ key, lngLat }) => [key, lngLat]))
  return {
    type: 'FeatureCollection',
    features: plotted.flatMap(({ parentKey, lngLat }) => {
      const parent = parentKey === undefined ? undefined : byKey.get(parentKey)
      return parent
        ? [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: [lngLat, nearestTurn(parent, lngLat[0])],
              },
              properties: {},
            },
          ]
        : []
    }),
  }
}

/** `colorOf` gives each entity's colour as text MapLibre can read, like a hex value. */
export function plotEntities(
  entities: SpatialEntity[],
  swapped = false,
  colorOf: (key: string) => string = () => '',
  /** Which of the legend's colours a point has, counted when points are merged. */
  slotOf: (key: string) => number = () => 0,
): GeoPlot {
  const plotted = entities.flatMap((entity): PlottedEntity[] => {
    const lngLat = toLngLat(entity.position, swapped)
    return lngLat ? [{ ...entity, lngLat }] : []
  })
  return {
    entities: plotted,
    skipped: entities.length - plotted.length,
    collection: {
      type: 'FeatureCollection',
      features: plotted.map(({ key, lngLat }, index) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: lngLat },
        properties: { key, index, color: colorOf(key), slot: slotOf(key) },
      })),
    },
    links: parentLinks(plotted),
  }
}

/** Splits a name into words, so `translation` isn't mistaken for `lat`. */
function nameWords(name: string) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
}

/** Picks the source most likely to hold coordinates, as most worlds also have Transforms. */
export function pickGeoSource(detected: DetectedSource[]): PositionSource {
  return (
    detected.find(({ component, path }) =>
      nameWords(`${component.split('::').at(-1)} ${path}`).some((word) =>
        GEOGRAPHIC_WORDS.has(word),
      ),
    ) ?? DEFAULT_SOURCE
  )
}

/** How deep into a component's fields to look for a geographic name, as `findPointPaths` looks. */
const FIELD_DEPTH = 3

const isGeographic = (name: string) => nameWords(name).some((word) => GEOGRAPHIC_WORDS.has(word))

/** Whether a type, or a field within `depth` levels of it, has a geographic name. */
function namesGeography(registry: Registry, typePath: string, depth: number, seen: Set<string>): boolean {
  const type = registry[typePath]
  if (!type || seen.has(typePath)) return false
  seen.add(typePath)
  if (isGeographic(type.shortPath)) return true
  if (depth >= FIELD_DEPTH) return false
  const fields = [
    ...Object.entries(type.properties ?? {}),
    ...(type.oneOf ?? []).flatMap((variant) => Object.entries(variant.properties ?? {})),
  ]
  return (
    fields.some(([name]) => isGeographic(name)) ||
    [...fields.map(([, ref]) => ref), ...(type.prefixItems ?? [])].some((ref) => {
      const inner = refName(ref)
      return inner !== undefined && namesGeography(registry, inner, depth + 1, seen)
    })
  )
}

/**
 * The components that could hold coordinates by `pickGeoSource`'s rule: the app's own
 * whose name, or the name of a field in them, has a geographic word. Taken from the registry
 * alone. Bevy's own are left out: none holds coordinates, and `PointerLocation` and others
 * only cost a request each.
 */
export function geoCandidates(registry: Registry) {
  return componentTypes(registry)
    .filter(({ typePath }) => !isEngineCrate(typePath.split('::')[0]))
    .filter(({ typePath }) => namesGeography(registry, typePath, 0, new Set()))
    .map(({ typePath }) => typePath)
}

/**
 * Finds the position sources in the components `geoCandidates` names, each with how many
 * entities hold it, most first. It reads only those components' holders, and one value of
 * each, where `detectSources` reads every entity's ID and a sample of entities in full: at
 * 250,000 entities that took about 3s, before the globe could read a single point.
 */
export async function detectGeoSources(client: BrpClient, registry: Registry): Promise<DetectedSource[]> {
  const candidates = geoCandidates(registry)
  if (candidates.length === 0) return []
  // One at a time, since each can return most of the world.
  const holders = await client.callAll<QueryRow[]>(
    'world.query',
    candidates.map((component) => ({ data: {}, filter: { with: [component] } })),
    undefined,
    1,
  )
  // The globe then reads the one it picks, whose survey can use these IDs.
  candidates.forEach((component, i) => {
    const result = holders[i]
    if (result.ok) rememberMatching(client, { data: {}, filter: { with: [component] } }, result.value)
  })
  const held = candidates.flatMap((component, i) => {
    const result = holders[i]
    return result.ok && result.value.length > 0
      ? [{ component, count: result.value.length, entity: result.value[0].entity as EntityId }]
      : []
  })
  const values = await client.callAll<{ components: Record<string, unknown> }>(
    'world.get_components',
    held.map(({ component, entity }) => ({ entity, components: [component] })),
  )
  const found = held.flatMap(({ component, count }, i) => {
    const value = values[i]
    return value.ok
      ? findPointPaths(value.value.components[component]).map((path) => ({ component, path, count }))
      : []
  })
  return found.toSorted((a, b) => b.count - a.count || sourceKey(a).localeCompare(sourceKey(b)))
}

/** Whether `pickGeoSource` found a geographic source, rather than falling back to the default. */
export function isGeoPick(source: PositionSource) {
  return sourceKey(source) !== sourceKey(DEFAULT_SOURCE)
}

/**
 * The west and east edges around every longitude, leaving out the widest empty gap.
 * When that gap isn't the one at 180°, the edges cross it, and east goes past 180.
 */
function lngRange(lngs: number[]): [number, number] {
  const sorted = [...lngs].sort((a, b) => a - b)
  const turn = 2 * MAX_LONGITUDE
  // The gap round the back, from the most easterly point to the most westerly.
  let widest = sorted[0] + turn - sorted[sorted.length - 1]
  let range: [number, number] = [sorted[0], sorted[sorted.length - 1]]
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1]
    if (gap > widest) {
      widest = gap
      range = [sorted[i], sorted[i - 1] + turn]
    }
  }
  return range
}

/** The south-west and north-east corners around every point, the short way round. */
export function plotBounds(entities: PlottedEntity[]): [LngLat, LngLat] | undefined {
  if (entities.length === 0) {
    return undefined
  }
  let south = entities[0].lngLat[1]
  let north = south
  for (const { lngLat: [, lat] } of entities) {
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  const [west, east] = lngRange(entities.map(({ lngLat: [lng] }) => lng))
  return [
    [west, south],
    [east, north],
  ]
}

/** Wider or taller than this, in degrees, and a box round every point can't all be in view. */
const MAX_FIT_SPAN = 120
/** Shows about a hemisphere, for points spread too widely to fit. */
export const SPREAD_ZOOM = 1.2

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** How to frame the points: a box round them all, or, when they're spread across the world, the middle of most of them. */
export type PlotFrame = { bounds: [LngLat, LngLat] } | { center: LngLat; zoom: number }

/**
 * Frames the points for Fit. A box round them all works until they're spread round the world,
 * when its middle can be empty ocean, with most of them out of sight round the back. Then it
 * centres on the median point, which is where most of them are, a few far-off ones aside.
 */
export function plotFrame(entities: PlottedEntity[]): PlotFrame | undefined {
  const bounds = plotBounds(entities)
  if (!bounds) {
    return undefined
  }
  const [[west, south], [east, north]] = bounds
  if (east - west <= MAX_FIT_SPAN && north - south <= MAX_FIT_SPAN) {
    return { bounds }
  }
  // Longitudes counted east from the west edge, so points either side of 180° stay together.
  const turn = 2 * MAX_LONGITUDE
  const lngs = entities.map(({ lngLat: [lng] }) => (lng < west ? lng + turn : lng))
  const lng = ((median(lngs) + MAX_LONGITUDE) % turn) - MAX_LONGITUDE
  return {
    center: [lng, median(entities.map(({ lngLat: [, lat] }) => lat))],
    zoom: SPREAD_ZOOM,
  }
}

/** The Earth's mean radius, which is what distances on the map are measured against. */
const EARTH_RADIUS_KM = 6371.0088
const KM_PER_MILE = 1.609344

const radians = (degrees: number) => (degrees * Math.PI) / 180
const degrees = (radians: number) => (radians * 180) / Math.PI

/** The distance between two points along the Earth's surface, in kilometres. */
export function distanceKm([lng1, lat1]: LngLat, [lng2, lat2]: LngLat) {
  const dLat = radians(lat2 - lat1)
  const dLng = radians(lng2 - lng1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** A distance in kilometres and miles, like `1,234 km · 767 mi`, or metres when short. */
export function formatDistance(km: number) {
  const metric = km < 1 ? `${Math.round(km * 1000)} m` : `${Math.round(km).toLocaleString('en')} km`
  const miles = km / KM_PER_MILE
  const imperial = miles < 1 ? `${miles.toFixed(2)} mi` : `${Math.round(miles).toLocaleString('en')} mi`
  return `${metric} · ${imperial}`
}

/**
 * Points along the shortest path between two places, which on a globe is a curve, so a line
 * drawn through them follows the surface. Spherical linear interpolation of unit vectors.
 */
export function greatCircle(from: LngLat, to: LngLat, segments = 64): LngLat[] {
  const toVector = ([lng, lat]: LngLat) => [
    Math.cos(radians(lat)) * Math.cos(radians(lng)),
    Math.cos(radians(lat)) * Math.sin(radians(lng)),
    Math.sin(radians(lat)),
  ]
  const [a, b] = [toVector(from), toVector(to)]
  const angle = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
  if (angle < 1e-9) {
    return [from, to]
  }
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments
    const [wa, wb] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)]
    const [x, y, z] = [0, 1, 2].map((axis) => wa * a[axis] + wb * b[axis])
    return [degrees(Math.atan2(y, x)), degrees(Math.atan2(z, Math.hypot(x, y)))] as LngLat
  })
}

/** The measure line between two places, with each point kept within half a turn of the last, so it crosses 180°. */
export function measureLine(from: LngLat, to: LngLat): LngLat[] {
  const path = greatCircle(from, to)
  for (let i = 1; i < path.length; i++) {
    path[i] = nearestTurn(path[i], path[i - 1][0])
  }
  return path
}
