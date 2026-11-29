import type { ExpressionSpecification, Map as MapLibre, StyleSpecification } from 'maplibre-gl'
import countries from '@/assets/world/countries-50m.json'
import { features, sharedBorders, type TopoCollection, type Topology } from '@/map/topojson'

export const ENTITY_SOURCE = 'entities'
/** The same points again, with those that would overlap on screen merged, for Points. */
export const MERGE_SOURCE = 'merged'
/** One marker for several points that would cover each other. */
export const MERGED_LAYER = 'merged'
/** The points Points draws alone, because none overlap them. */
export const MERGED_POINT_LAYER = 'merged-points'
export const SELECTED_LAYER = 'selected'
export const LINK_SOURCE = 'links'
export const LINK_LAYER = 'links'
export const PULSE_LAYER = 'pulse'
/** The same points again, grouped where they're close, for Groups. */
export const CLUSTER_SOURCE = 'clusters'
export const CLUSTER_LAYER = 'clusters'
/** The points Groups leaves alone, because nothing is close to them. */
export const GROUPED_POINT_LAYER = 'grouped-points'
export const HEAT_LAYER = 'heat'
export const MEASURE_SOURCE = 'measure'
export const MEASURE_LINE_LAYER = 'measure-line'
export const MEASURE_POINT_LAYER = 'measure-points'

/** How the points show: one by one, grouped where they're close, or as a heat map. */
export type GlobeDisplay = 'points' | 'groups' | 'heat'

/** Which layers each display shows. The selected point and links are handled apart. */
export const DISPLAY_LAYERS: Record<GlobeDisplay, string[]> = {
  points: [MERGED_POINT_LAYER, MERGED_LAYER, PULSE_LAYER],
  groups: [GROUPED_POINT_LAYER, CLUSTER_LAYER],
  heat: [HEAT_LAYER],
}

/** The layers that can be clicked or hovered for an entity, in each display. */
export const HIT_LAYERS: Record<GlobeDisplay, string[]> = {
  points: [MERGED_POINT_LAYER, MERGED_LAYER],
  groups: [GROUPED_POINT_LAYER, CLUSTER_LAYER],
  heat: [],
}

const NOT_GROUPED: ['!', ['has', string]] = ['!', ['has', 'point_count']]

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const NOTHING_SELECTED = ''

/** Natural Earth's 1:50m countries, as world-atlas prepares them. */
const world = countries as Topology & { objects: { countries: TopoCollection; land: TopoCollection } }

export function selectedFilter(key?: string) {
  return ['==', ['get', 'key'], key ?? NOTHING_SELECTED] as ['==', ['get', string], string]
}

// MapLibre can't read CSS variables, so the theme's colours are resolved here.
function themeColors(element: HTMLElement) {
  const color = (name: string) => getComputedStyle(element).getPropertyValue(name).trim()
  return {
    ocean: color('--muted'),
    land: color('--border'),
    line: color('--ps-border-control'),
    selectedFill: color('--background'),
    selectedStroke: color('--primary'),
    group: color('--primary'),
    hot: color('--ps-warning'),
  }
}

/** Heat from clear through the accent to the warning colour, which reads in either theme. */
function heatColor(colors: ReturnType<typeof themeColors>): ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['heatmap-density'],
    0,
    'rgba(0, 0, 0, 0)',
    0.3,
    colors.group,
    1,
    colors.hot,
  ]
}

/** The bundled outline layers, which a detailed map replaces with its own. */
const OUTLINE_LAYERS = ['ocean', 'land', 'borders']

/** Repaints the theme's colours after the day/night theme changes. */
export function applyTheme(map: MapLibre) {
  const colors = themeColors(map.getContainer())
  // A detailed map has its own colours for the ground, from a style for each theme.
  if (map.getLayer('ocean')) {
    map.setPaintProperty('ocean', 'background-color', colors.ocean)
    map.setPaintProperty('land', 'fill-color', colors.land)
    map.setPaintProperty('borders', 'line-color', colors.line)
  }
  map.setPaintProperty(LINK_LAYER, 'line-color', colors.line)
  map.setPaintProperty(SELECTED_LAYER, 'circle-color', colors.selectedFill)
  map.setPaintProperty(SELECTED_LAYER, 'circle-stroke-color', colors.selectedStroke)
  map.setPaintProperty(CLUSTER_LAYER, 'circle-color', colors.group)
  map.setPaintProperty(CLUSTER_LAYER, 'circle-stroke-color', colors.selectedFill)
  map.setPaintProperty(MERGED_LAYER, 'circle-stroke-color', colors.selectedFill)
  map.setPaintProperty(HEAT_LAYER, 'heatmap-color', heatColor(colors))
  map.setPaintProperty(MEASURE_LINE_LAYER, 'line-color', colors.hot)
  map.setPaintProperty(MEASURE_POINT_LAYER, 'circle-color', colors.hot)
}

/**
 * A point's radius in pixels, the same at every zoom. Shrinking points as the globe zoomed
 * out made a tight group of them, seen whole, too small to find.
 */
const POINT_RADIUS = 7
/** A merged marker is a little larger than a point, so it reads as more than one. */
const MERGED_RADIUS = 9
/**
 * Points closer than this, in pixels, are merged in Points. About a point's width, so only
 * points that would cover each other merge, and those apart are drawn as before. Zoomed out
 * on 250,000 points, this draws a few thousand markers instead, which keeps moving smooth.
 */
const MERGE_RADIUS = 12
/** Past this zoom nothing merges, so every point shows on its own, even ones close together. */
const MERGE_MAX_ZOOM = 16

/**
 * How many colour slots a point can be in: the legend's colours, then Other. Each point carries
 * its slot, and a merged marker counts its points in each, to take its most common colour.
 */
export const COLOR_SLOTS = 8
const slotKey = (slot: number) => `slot${slot}`
const SLOT_COUNTS = Object.fromEntries(
  Array.from({ length: COLOR_SLOTS }, (_, slot) => [
    slotKey(slot),
    ['+', ['case', ['==', ['get', 'slot'], slot], 1, 0]] as ExpressionSpecification,
  ]),
)

/** The colour of the slot most of a merged marker's points are in, from each slot's colour. */
export function mergedColor(colors: string[]): ExpressionSpecification {
  const count = (slot: number): ExpressionSpecification => ['get', slotKey(slot)]
  const cases = colors.slice(0, -1).flatMap((color, slot) => {
    const others = colors.map((_, other) => other).filter((other) => other !== slot)
    return [['all', ...others.map((other) => ['>=', count(slot), count(other)])], color]
  })
  return ['case', ...cases, colors.at(-1) ?? '#888'] as ExpressionSpecification
}

/** The globe's look. Outlines are bundled, so Periscope never needs a map service. */
export function globeStyle(element: HTMLElement): StyleSpecification {
  const colors = themeColors(element)
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      land: { type: 'geojson', data: features(world, world.objects.land) },
      borders: { type: 'geojson', data: sharedBorders(world, world.objects.countries) },
      [ENTITY_SOURCE]: { type: 'geojson', data: EMPTY },
      // Grouped within 40 pixels, until zoomed in far enough that every point shows alone.
      [CLUSTER_SOURCE]: { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 40, clusterMaxZoom: 14 },
      [MERGE_SOURCE]: {
        type: 'geojson',
        data: EMPTY,
        cluster: true,
        clusterRadius: MERGE_RADIUS,
        clusterMaxZoom: MERGE_MAX_ZOOM,
        clusterProperties: SLOT_COUNTS,
      },
      [LINK_SOURCE]: { type: 'geojson', data: EMPTY },
      [MEASURE_SOURCE]: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'ocean', type: 'background', paint: { 'background-color': colors.ocean } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': colors.land } },
      {
        id: 'borders',
        type: 'line',
        source: 'borders',
        paint: { 'line-color': colors.line, 'line-width': 0.5, 'line-opacity': 0.6 },
      },
      {
        id: HEAT_LAYER,
        type: 'heatmap',
        // The merged points, each weighed by how many it holds, give the same heat for far
        // less work. From every point, a 250,000-point heat map took over a second a frame
        // to move.
        source: MERGE_SOURCE,
        layout: { visibility: 'none' },
        paint: {
          'heatmap-weight': ['coalesce', ['get', 'point_count'], 1],
          'heatmap-color': heatColor(colors),
          // Wider and stronger zoomed out, where points are closer together on screen.
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 12, 6, 28],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 0.6, 6, 1.5],
          'heatmap-opacity': 0.85,
        },
      },
      {
        id: LINK_LAYER,
        type: 'line',
        source: LINK_SOURCE,
        paint: { 'line-color': colors.line, 'line-width': 1, 'line-opacity': 0.5 },
      },
      {
        id: PULSE_LAYER,
        type: 'circle',
        source: ENTITY_SOURCE,
        paint: {
          'circle-opacity': 0,
          'circle-stroke-color': ['get', 'color'],
          'circle-stroke-width': 1,
          'circle-stroke-opacity': 0,
        },
      },
      {
        id: MERGED_POINT_LAYER,
        type: 'circle',
        source: MERGE_SOURCE,
        filter: NOT_GROUPED,
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': POINT_RADIUS },
      },
      {
        id: MERGED_LAYER,
        type: 'circle',
        source: MERGE_SOURCE,
        filter: ['has', 'point_count'],
        paint: {
          // Set from the theme and legend once the map knows them.
          'circle-color': colors.group,
          'circle-radius': MERGED_RADIUS,
          'circle-stroke-color': colors.selectedFill,
          'circle-stroke-width': 1.5,
        },
      },
      {
        id: GROUPED_POINT_LAYER,
        type: 'circle',
        source: CLUSTER_SOURCE,
        filter: NOT_GROUPED,
        layout: { visibility: 'none' },
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': POINT_RADIUS },
      },
      {
        id: CLUSTER_LAYER,
        type: 'circle',
        source: CLUSTER_SOURCE,
        filter: ['has', 'point_count'],
        layout: { visibility: 'none' },
        paint: {
          'circle-color': colors.group,
          'circle-opacity': 0.85,
          // Bigger for bigger groups, in steps, so sizes can be compared.
          'circle-radius': ['step', ['get', 'point_count'], 13, 10, 17, 50, 22, 200, 28],
          'circle-stroke-color': colors.selectedFill,
          'circle-stroke-width': 2,
        },
      },
      {
        id: SELECTED_LAYER,
        type: 'circle',
        source: ENTITY_SOURCE,
        filter: selectedFilter(),
        paint: {
          'circle-color': colors.selectedFill,
          'circle-radius': POINT_RADIUS,
          'circle-stroke-color': colors.selectedStroke,
          'circle-stroke-width': 2,
        },
      },
      {
        id: MEASURE_LINE_LAYER,
        type: 'line',
        source: MEASURE_SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': colors.hot, 'line-width': 2, 'line-dasharray': [2, 1] },
      },
      {
        id: MEASURE_POINT_LAYER,
        type: 'circle',
        source: MEASURE_SOURCE,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-color': colors.hot,
          'circle-radius': 5,
          'circle-stroke-color': colors.selectedFill,
          'circle-stroke-width': 2,
        },
      },
    ],
  }
}

/**
 * OpenFreeMap's styles, with roads and place names from OpenStreetMap, free and without a key:
 * a light, muted one for the day theme and a dark one for night. Only used when chosen, since
 * it means asking OpenFreeMap for the map around where you're looking.
 */
const DETAILED_STYLES: Record<'day' | 'night', string> = {
  day: 'https://tiles.openfreemap.org/styles/positron',
  night: 'https://tiles.openfreemap.org/styles/dark',
}

const loaded = new Map<string, Promise<StyleSpecification>>()

/** Fetches the detailed map's style for a theme, once. A failure isn't kept, so it can be tried again. */
export function loadDetailedStyle(theme: 'day' | 'night') {
  const url = DETAILED_STYLES[theme]
  if (!loaded.has(url)) {
    const request = fetch(url).then((response) => {
      if (!response.ok) {
        throw new Error(`OpenFreeMap answered ${response.status}.`)
      }
      return response.json() as Promise<StyleSpecification>
    })
    request.catch(() => loaded.delete(url))
    loaded.set(url, request)
  }
  return loaded.get(url)!
}

/**
 * A detailed map's style with Periscope's layers laid over it: the points, groups, heat map,
 * links, selection and measuring line, in place of the bundled outlines.
 */
export function detailedStyle(base: StyleSpecification, element: HTMLElement): StyleSpecification {
  const ours = globeStyle(element)
  const sources = Object.fromEntries(
    Object.entries(ours.sources).filter(([id]) => !OUTLINE_LAYERS.includes(id)),
  )
  return {
    ...base,
    projection: ours.projection,
    sources: { ...base.sources, ...sources },
    layers: [...base.layers, ...ours.layers.filter(({ id }) => !OUTLINE_LAYERS.includes(id))],
  }
}
