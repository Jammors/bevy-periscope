import { stringifyJson } from '@/brp/json'
import type { QueryRow } from '@/brp/world'

export const OPERATORS = ['=', '!=', '<', '<=', '>', '>=', 'contains'] as const

export type Operator = (typeof OPERATORS)[number]

/** A field of a component, addressed like `current` or `0.1`. An empty path is the whole value. */
export type Field = { component: string; path: string }

export type ValueFilter = Field & { operator: Operator; value: string }

export type Sort = Field & { descending: boolean }

export type Query = {
  columns: string[]
  with: string[]
  without: string[]
  has: string[]
  filters: ValueFilter[]
  sort?: Sort
}

export const EMPTY_QUERY: Query = { columns: [], with: [], without: [], has: [], filters: [] }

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
    return typeof current === 'object' && current !== null
      ? (current as Record<string, unknown>)[key]
      : undefined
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

/** Orders numerically when both sides are numbers, and as text otherwise. */
function compare(a: unknown, b: unknown) {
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
