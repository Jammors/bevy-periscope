import type { BrpClient } from '@/brp/client'
import type { EntityDetails, QueryRow } from '@/brp/world'
import { sampleEvenly } from '@/map/archetypes'
import { type Registry, shortName } from '@/schema/registry'

export const GLOBAL_TRANSFORM = 'bevy_transform::components::global_transform::GlobalTransform'

const SAMPLE_SIZE = 60
const MAX_DEPTH = 3
const AFFINE_LENGTH = 12
/** Vector-shaped fields that are not positions. */
const NOT_A_POSITION = /^(scale|size|extents?|velocity|acceleration|direction|normal|colou?r)$/i
const LONGITUDE_KEYS = ['lon', 'lng', 'long', 'longitude']
const LATITUDE_KEYS = ['lat', 'latitude']

export type Vector3 = [number, number, number]

/** Where the spatial map reads a position from. An empty path is the whole value. */
export type PositionSource = { component: string; path: string }

export type DetectedSource = PositionSource & { count: number }

export const DEFAULT_SOURCE: PositionSource = { component: GLOBAL_TRANSFORM, path: '' }

export function sourceKey({ component, path }: PositionSource) {
  return `${component}|${path}`
}

export function sourceLabel(registry: Registry, { component, path }: PositionSource) {
  const name = shortName(registry, component)
  return path === '' ? name : `${name}.${path}`
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function readArray(value: unknown[]): Vector3 | undefined {
  if (!value.every(isNumber)) {
    return undefined
  }
  // A 3x4 matrix, such as GlobalTransform, ends with the translation.
  if (value.length === AFFINE_LENGTH) {
    return [value[9], value[10], value[11]]
  }
  if (value.length === 2 || value.length === 3) {
    return [value[0], value[1], value[2] ?? 0]
  }
  return undefined
}

function readObject(value: Record<string, unknown>): Vector3 | undefined {
  const { x, y, z } = value
  if (isNumber(x) && isNumber(y)) {
    return [x, y, isNumber(z) ? z : 0]
  }
  const find = (keys: string[]) => {
    const key = Object.keys(value).find((name) => keys.includes(name.toLowerCase()))
    return key === undefined ? undefined : value[key]
  }
  const [lon, lat] = [find(LONGITUDE_KEYS), find(LATITUDE_KEYS)]
  return isNumber(lon) && isNumber(lat) ? [lon, lat, 0] : undefined
}

/** Reads a position from any common shape. Longitude maps to x and latitude to y. */
export function readPoint(value: unknown): Vector3 | undefined {
  if (Array.isArray(value)) {
    return readArray(value)
  }
  return typeof value === 'object' && value !== null
    ? readObject(value as Record<string, unknown>)
    : undefined
}

/** Finds every position-shaped field in a value, as dotted paths. */
export function findPointPaths(value: unknown, prefix = '', depth = 0): string[] {
  if (readPoint(value)) {
    return [prefix]
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value) || depth >= MAX_DEPTH) {
    return []
  }
  return Object.entries(value).flatMap(([key, item]) =>
    NOT_A_POSITION.test(key)
      ? []
      : findPointPaths(item, prefix === '' ? key : `${prefix}.${key}`, depth + 1),
  )
}

/** Tallies position-shaped fields across sampled components, most common first. */
export function rankSources(samples: Record<string, unknown>[]): DetectedSource[] {
  const found = new Map<string, DetectedSource>()
  for (const components of samples) {
    for (const [component, value] of Object.entries(components)) {
      for (const path of findPointPaths(value)) {
        const key = sourceKey({ component, path })
        const source = found.get(key) ?? { component, path, count: 0 }
        source.count += 1
        found.set(key, source)
      }
    }
  }
  return [...found.values()].toSorted(
    (a, b) => b.count - a.count || a.component.localeCompare(b.component),
  )
}

/** Looks through a sample of entities for anything that holds a position. */
export async function detectSources(client: BrpClient) {
  const rows = await client.call<QueryRow[]>('world.query', { data: {} })
  const ids = sampleEvenly(rows.map((row) => row.entity), SAMPLE_SIZE)
  const lists = await client.callAll<string[]>(
    'world.list_components',
    ids.map((entity) => ({ entity })),
  )
  const details = await client.callAll<EntityDetails>(
    'world.get_components',
    ids.flatMap((entity, i) => {
      const list = lists[i]
      return list.ok ? [{ entity, components: list.value }] : []
    }),
  )
  return rankSources(details.flatMap((detail) => (detail.ok ? [detail.value.components] : [])))
}

const storageKey = (url: string) => `periscope-position:${url}`
const globeStorageKey = (url: string) => `periscope-globe-position:${url}`

function readSaved(key: string, storage?: Pick<Storage, 'getItem'>) {
  try {
    const saved = (storage ?? localStorage).getItem(key)
    const parsed: unknown = saved === null ? undefined : JSON.parse(saved)
    const { component, path } = (parsed ?? {}) as Partial<PositionSource>
    return typeof component === 'string' && typeof path === 'string'
      ? { component, path }
      : undefined
  } catch {
    return undefined
  }
}

/** The source chosen for this app last time, if the browser still has it. */
export function loadSource(url: string, storage?: Pick<Storage, 'getItem'>): PositionSource {
  return readSaved(storageKey(url), storage) ?? DEFAULT_SOURCE
}

/** The globe keeps its own choice, because game units and coordinates rarely share a source. */
export function loadGlobeSource(url: string, storage?: Pick<Storage, 'getItem'>) {
  return readSaved(globeStorageKey(url), storage)
}

export function saveSource(
  url: string,
  source: PositionSource,
  storage?: Pick<Storage, 'setItem'>,
) {
  try {
    ;(storage ?? localStorage).setItem(storageKey(url), JSON.stringify(source))
  } catch {
    // Without storage, the choice lasts until the page closes.
  }
}

export function saveGlobeSource(
  url: string,
  source: PositionSource,
  storage?: Pick<Storage, 'setItem'>,
) {
  try {
    ;(storage ?? localStorage).setItem(globeStorageKey(url), JSON.stringify(source))
  } catch {
    // Without storage, the choice lasts until the page closes.
  }
}
