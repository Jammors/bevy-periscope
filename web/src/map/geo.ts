import type { EntityId } from '@/brp/world'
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

export type PlottedEntity = { key: string; id: EntityId; lngLat: LngLat }

export type GeoPlot = {
  entities: PlottedEntity[]
  /** How many had a position that can't be a coordinate. */
  skipped: number
  collection: GeoJSON.FeatureCollection<GeoJSON.Point>
}

/** Reads a position as a coordinate, or nothing if it can't be one. Sources give x as longitude. */
export function toLngLat([x, y]: Vector3, swapped = false): LngLat | undefined {
  const [lng, lat] = swapped ? [y, x] : [x, y]
  return Math.abs(lng) <= MAX_LONGITUDE && Math.abs(lat) <= MAX_LATITUDE ? [lng, lat] : undefined
}

export function plotEntities(entities: SpatialEntity[], swapped = false): GeoPlot {
  const plotted = entities.flatMap(({ key, id, position }): PlottedEntity[] => {
    const lngLat = toLngLat(position, swapped)
    return lngLat ? [{ key, id, lngLat }] : []
  })
  return {
    entities: plotted,
    skipped: entities.length - plotted.length,
    collection: {
      type: 'FeatureCollection',
      features: plotted.map(({ key, lngLat }, index) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: lngLat },
        properties: { key, index },
      })),
    },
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

/** The south-west and north-east corners around every point. */
export function plotBounds(entities: PlottedEntity[]): [LngLat, LngLat] | undefined {
  if (entities.length === 0) {
    return undefined
  }
  let [west, south] = entities[0].lngLat
  let [east, north] = entities[0].lngLat
  for (const { lngLat: [lng, lat] } of entities) {
    west = Math.min(west, lng)
    east = Math.max(east, lng)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  return [
    [west, south],
    [east, north],
  ]
}
