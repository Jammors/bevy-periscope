import { type DetectedSource, DEFAULT_SOURCE, type PositionSource, type Vector3 } from '@/map/positionSource'
import type { SpatialEntity } from '@/map/spatial'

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
        properties: { key, index, color: colorOf(key) },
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
