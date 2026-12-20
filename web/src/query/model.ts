import { parseJson, stringifyJson } from '@/brp/json'
import { NAME_COMPONENT, type QueryRow } from '@/brp/world'
import { canSerialize, hasNoFields, type Registry } from '@/schema/registry'

export const OPERATORS = ['=', '!=', '<', '<=', '>', '>=', 'contains'] as const

export type Operator = (typeof OPERATORS)[number]

/** A field of a component, addressed like `current` or `0.1`. An empty path is the whole value. */
export type Field = { component: string; path: string }

export type ValueFilter = Field & { operator: Operator; value: string }

export type Sort = Field & { descending: boolean }

/** Like Bevy's `Query`: the entities `With` every component and `Without` the others. */
export type Query = {
  with: string[]
  without: string[]
  filters: ValueFilter[]
  sort?: Sort
}

export const EMPTY_QUERY: Query = { with: [], without: [], filters: [] }

const LIST_KEYS = ['with', 'without'] as const

/**
 * The components shown as columns: each one in `with` that has a value to show, like `&T`
 * in a Bevy query. Markers with no fields and types without serde support only narrow the
 * matches, and Name is left out, since every row shows it already.
 */
export function columnsOf(query: Query, registry: Registry) {
  return query.with.filter(
    (typePath) => typePath !== NAME_COMPONENT && canSerialize(registry, typePath) && !hasNoFields(registry, typePath),
  )
}

/** Writes a query as short JSON, leaving out empty lists, for a link or for storage. */
export function encodeQuery(query: Query) {
  return stringifyJson(
    Object.fromEntries(
      Object.entries(query).filter(([, value]) => !Array.isArray(value) || value.length > 0),
    ),
  )
}

const isText = (value: unknown): value is string => typeof value === 'string'

function isField(value: unknown): value is Field {
  const field = value as Partial<Field> | null
  return typeof field === 'object' && field !== null && isText(field.component) && isText(field.path)
}

function isFilter(value: unknown): value is ValueFilter {
  const filter = value as Partial<ValueFilter>
  return (
    isField(value) &&
    OPERATORS.includes(filter.operator as Operator) &&
    isText(filter.value)
  )
}

/** Reads a query that `encodeQuery` wrote, or returns undefined if it isn't one. */
export function decodeQuery(text: string): Query | undefined {
  let parsed: unknown
  try {
    parsed = parseJson(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined
  }
  const raw = parsed as Record<string, unknown>
  const query: Query = { ...EMPTY_QUERY }
  for (const key of LIST_KEYS) {
    const list = raw[key] ?? []
    if (!Array.isArray(list) || !list.every(isText)) {
      return undefined
    }
    query[key] = list
  }
  const filters = raw.filters ?? []
  if (!Array.isArray(filters) || !filters.every(isFilter)) {
    return undefined
  }
  query.filters = filters
  if (raw.sort !== undefined) {
    const descending = (raw.sort as Partial<Sort> | null)?.descending
    if (!isField(raw.sort) || typeof descending !== 'boolean') {
      return undefined
    }
    query.sort = { component: raw.sort.component, path: raw.sort.path, descending }
  }
  return query
}

/** A query for the entities with a component. */
export function entitiesWith(typePath: string): Query {
  return { ...EMPTY_QUERY, with: [typePath] }
}

/** BRP can't filter or sort on values, so these queries must fetch them all. */
export function needsAllValues(query: Query) {
  return query.filters.length > 0 || query.sort !== undefined
}

export function readField(row: QueryRow, { component, path }: Field) {
  const value = row.components[component]
  if (path === '') {
    return value
  }
  return path.split('.').reduce<unknown>((current, key) => {
    if (typeof current !== 'object' || current === null) {
      return undefined
    }
    const fields = current as Record<string, unknown>
    if (key in fields) {
      return fields[key]
    }
    // The builder suggests Rust's field names, but values use serde's, which may have
    // changed their case, like primary_weapon to primaryWeapon.
    const loose = key.replaceAll('_', '').toLowerCase()
    const match = Object.keys(fields).find((name) => name.replaceAll('_', '').toLowerCase() === loose)
    return match === undefined ? undefined : fields[match]
  }, value)
}

function toNumber(value: unknown) {
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value)
    return Number.isNaN(number) ? undefined : number
  }
  return undefined
}

function toText(value: unknown) {
  return typeof value === 'string' ? value : stringifyJson(value)
}

/** An integer as a bigint, so `u64` values above 2^53 compare exactly. */
function toBigInt(value: unknown) {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value)
  if (typeof value === 'string' && /^\s*-?\d+\s*$/.test(value)) return BigInt(value.trim())
  return undefined
}

/** Orders numerically when both sides are numbers, and as text otherwise. */
function compare(a: unknown, b: unknown) {
  const [bigA, bigB] = [toBigInt(a), toBigInt(b)]
  if (bigA !== undefined && bigB !== undefined) {
    return bigA < bigB ? -1 : Number(bigA > bigB)
  }
  const [numberA, numberB] = [toNumber(a), toNumber(b)]
  if (numberA !== undefined && numberB !== undefined) {
    return numberA - numberB
  }
  return toText(a).localeCompare(toText(b))
}

/** A row without the field never matches, even for `!=`. */
export function matchesFilter(row: QueryRow, filter: ValueFilter) {
  const value = readField(row, filter)
  if (value === undefined) {
    return false
  }
  switch (filter.operator) {
    case '=':
      return compare(value, filter.value) === 0
    case '!=':
      return compare(value, filter.value) !== 0
    case '<':
      return compare(value, filter.value) < 0
    case '<=':
      return compare(value, filter.value) <= 0
    case '>':
      return compare(value, filter.value) > 0
    case '>=':
      return compare(value, filter.value) >= 0
    case 'contains':
      return toText(value).toLowerCase().includes(filter.value.toLowerCase())
  }
}

/** Sorts by a field, always placing rows without it last. */
export function sortRows(rows: QueryRow[], sort: Sort) {
  const direction = sort.descending ? -1 : 1
  return rows.toSorted((a, b) => {
    const [valueA, valueB] = [readField(a, sort), readField(b, sort)]
    if (valueA === undefined || valueB === undefined) {
      return Number(valueA === undefined) - Number(valueB === undefined)
    }
    return direction * compare(valueA, valueB)
  })
}
