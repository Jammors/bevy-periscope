import type { QueryRow } from '@/brp/world'
import { stringifyJson } from '@/brp/json'
import { readField, type Query } from '@/query/model'
import { refName } from '@/schema/edit'
import { canSerialize, type Registry, shortName } from '@/schema/registry'

const NUMBER_TYPES = ['float', 'int', 'uint']
/** How deep into nested structs fields are totalled. Deeper ones are rarely worth a line. */
const MAX_DEPTH = 3
/** At most this many fields per component, so one wide struct can't fill the list. */
const MAX_FIELDS = 12
/** Values counted by name, most common first, before the rest are summed up. */
export const TOP_VALUES = 10

/** A field worth totalling: a number, or something with few values, like a bool or an enum. */
export type TotalField = { path: string; kind: 'number' | 'value' }

const join = (path: string, key: string) => (path === '' ? key : `${path}.${key}`)

function isOption(typePath: string) {
  return typePath.startsWith('core::option::Option<')
}

/**
 * The fields of a type that can be totalled, from its schema: numbers, and bools, text and
 * enums, whose values are counted. Lists and maps are left out, since they hold many values.
 */
export function totalFields(registry: Registry, typePath: string, path = '', depth = 0): TotalField[] {
  const type = registry[typePath]
  if (!type || depth > MAX_DEPTH) return []
  if (type.kind === 'Value') {
    if (NUMBER_TYPES.includes(type.type ?? '')) return [{ path, kind: 'number' }]
    if (type.type === 'boolean' || type.type === 'string') return [{ path, kind: 'value' }]
    return []
  }
  if (type.kind === 'Struct' && type.properties) {
    return Object.entries(type.properties)
      .flatMap(([key, ref]) => {
        const inner = refName(ref)
        return inner ? totalFields(registry, inner, join(path, key), depth + 1) : []
      })
      .slice(0, MAX_FIELDS)
  }
  if (type.kind === 'TupleStruct' && type.prefixItems) {
    const items = type.prefixItems
    // BRP unwraps a single field, so its value stands for the whole.
    if (items.length === 1) {
      const inner = refName(items[0])
      return inner ? totalFields(registry, inner, path, depth) : []
    }
    return items
      .flatMap((ref, i) => {
        const inner = refName(ref)
        return inner ? totalFields(registry, inner, join(path, String(i)), depth + 1) : []
      })
      .slice(0, MAX_FIELDS)
  }
  if (type.kind === 'Enum') {
    // serde writes an Option as null or the value itself, so its fields are the value's.
    if (isOption(typePath)) {
      const inner = refName(type.oneOf?.find((variant) => variant.shortPath === 'Some')?.prefixItems?.[0])
      return inner ? totalFields(registry, inner, path, depth) : []
    }
    return [{ path, kind: 'value' }]
  }
  return []
}

export type NumberTotal = {
  kind: 'number'
  label: string
  count: number
  /** Matches without this field, or with no value in it. */
  missing: number
  min: number
  max: number
  mean: number
}

export type ValueTotal = {
  kind: 'value'
  label: string
  count: number
  missing: number
  distinct: number
  /** The most common values, most common first. */
  top: { value: string; count: number }[]
}

export type Total = NumberTotal | ValueTotal

function toNumber(value: unknown) {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  // Some integer types arrive as text when they're too big for JSON numbers.
  if (typeof value === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(value)) return Number(value)
  return undefined
}

/** A value as counted: an enum by its variant's name, and anything else as it prints. */
function toValue(value: unknown) {
  if (typeof value === 'string') return value
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const keys = Object.keys(value)
    if (keys.length === 1) return keys[0]
  }
  return stringifyJson(value)
}

function numberTotal(label: string, values: unknown[], missing: number): NumberTotal | undefined {
  const numbers = values.map(toNumber).filter((value) => value !== undefined)
  if (numbers.length === 0) return undefined
  let [min, max, sum] = [Infinity, -Infinity, 0]
  for (const number of numbers) {
    min = Math.min(min, number)
    max = Math.max(max, number)
    sum += number
  }
  return { kind: 'number', label, count: numbers.length, missing: missing + values.length - numbers.length, min, max, mean: sum / numbers.length }
}

function valueTotal(label: string, values: unknown[], missing: number): ValueTotal | undefined {
  if (values.length === 0) return undefined
  const counts = new Map<string, number>()
  for (const value of values) {
    const key = toValue(value)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const top = [...counts]
    .map(([value, count]) => ({ value, count }))
    .toSorted((a, b) => b.count - a.count || a.value.localeCompare(b.value))
    .slice(0, TOP_VALUES)
  return { kind: 'value', label, count: values.length, missing, distinct: counts.size, top }
}

/**
 * Totals each column's fields over every row: the range and average of numbers, and how
 * often each value appears for the rest. Fields no row has a value for are left out.
 */
export function totals(rows: QueryRow[], query: Query, registry: Registry): Total[] {
  return query.columns
    .filter((component) => canSerialize(registry, component))
    .flatMap((component) =>
      totalFields(registry, component).flatMap(({ path, kind }) => {
        const name = shortName(registry, component)
        const label = path === '' ? name : `${name}.${path}`
        const read = rows.map((row) => readField(row, { component, path }))
        const values = read.filter((value) => value !== undefined && value !== null)
        const missing = read.length - values.length
        const total = kind === 'number' ? numberTotal(label, values, missing) : valueTotal(label, values, missing)
        return total ? [total] : []
      }),
    )
}
