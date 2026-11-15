import type { ExpressionSpecification, Map as MapLibre, StyleSpecification } from 'maplibre-gl'
import { feature, mesh } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import countries from 'world-atlas/countries-50m.json'

export const ENTITY_SOURCE = 'entities'
export const ENTITY_LAYER = 'entities'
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
  points: [ENTITY_LAYER, PULSE_LAYER],
  groups: [GROUPED_POINT_LAYER, CLUSTER_LAYER],
  heat: [HEAT_LAYER],
}

/** The layers that can be clicked or hovered for an entity, in each display. */
export const HIT_LAYERS: Record<GlobeDisplay, string[]> = {
  points: [ENTITY_LAYER],
  groups: [GROUPED_POINT_LAYER, CLUSTER_LAYER],
  heat: [],
}

const NOT_GROUPED: ['!', ['has', string]] = ['!', ['has', 'point_count']]

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const NOTHING_SELECTED = ''

type Countries = Topology<{ countries: GeometryCollection; land: GeometryCollection }>

const world = countries as unknown as Countries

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
  map.setPaintProperty(HEAT_LAYER, 'heatmap-color', heatColor(colors))
  map.setPaintProperty(MEASURE_LINE_LAYER, 'line-color', colors.hot)
  map.setPaintProperty(MEASURE_POINT_LAYER, 'circle-color', colors.hot)
}

/** The globe's look. Outlines are bundled, so Periscope never needs a map service. */
export function globeStyle(element: HTMLElement): StyleSpecification {
  const colors = themeColors(element)
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      land: { type: 'geojson', data: feature(world, world.objects.land) },
      borders: {
        type: 'geojson',
        data: mesh(world, world.objects.countries, (a, b) => a !== b),
      },
      [ENTITY_SOURCE]: { type: 'geojson', data: EMPTY },
      // Grouped within 40 pixels, until zoomed in far enough that every point shows alone.
      [CLUSTER_SOURCE]: { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 40, clusterMaxZoom: 14 },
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
        source: ENTITY_SOURCE,
        layout: { visibility: 'none' },
        paint: {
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
        id: ENTITY_LAYER,
        type: 'circle',
        source: ENTITY_SOURCE,
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': 7 },
      },
      {
        id: GROUPED_POINT_LAYER,
        type: 'circle',
        source: CLUSTER_SOURCE,
        filter: NOT_GROUPED,
        layout: { visibility: 'none' },
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': 7 },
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
          'circle-radius': 7,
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
