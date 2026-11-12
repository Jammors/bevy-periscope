import type { Map as MapLibre, StyleSpecification } from 'maplibre-gl'
import { feature, mesh } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import countries from 'world-atlas/countries-50m.json'

export const ENTITY_SOURCE = 'entities'
export const ENTITY_LAYER = 'entities'
export const SELECTED_LAYER = 'selected'
export const LINK_SOURCE = 'links'
export const LINK_LAYER = 'links'
export const PULSE_LAYER = 'pulse'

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
  }
}

/** Repaints the theme's colours after the day/night theme changes. */
export function applyTheme(map: MapLibre) {
  const colors = themeColors(map.getContainer())
  map.setPaintProperty('ocean', 'background-color', colors.ocean)
  map.setPaintProperty('land', 'fill-color', colors.land)
  map.setPaintProperty('borders', 'line-color', colors.line)
  map.setPaintProperty(LINK_LAYER, 'line-color', colors.line)
  map.setPaintProperty(SELECTED_LAYER, 'circle-color', colors.selectedFill)
  map.setPaintProperty(SELECTED_LAYER, 'circle-stroke-color', colors.selectedStroke)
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
      [LINK_SOURCE]: { type: 'geojson', data: EMPTY },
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
    ],
  }
}
