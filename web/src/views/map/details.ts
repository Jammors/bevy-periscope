import { stringifyJson } from '@/brp/json'

// Enough to see a value move, without the float noise that makes positions too long to read.
const DECIMALS = 3
// A few fields, each on a line, is what fits a narrow sidebar.
const MAX_FIELDS = 5
const MAX_INLINE = 4

/** A copy of a value with long decimals rounded, for a preview. Whole numbers stay as they are. */
export function roundDecimals(value: unknown): unknown {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : Number(value.toFixed(DECIMALS))
  }
  if (Array.isArray(value)) {
    return value.map(roundDecimals)
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, roundDecimals(item)]))
  }
  return value
}

const isPlain = (value: unknown) => typeof value !== 'object' || value === null

/** One value on one line: a small object of plain values written out, like `x 1 y 2 z 0`. */
function inline(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    return value.length <= MAX_INLINE && value.every(isPlain)
      ? `[${value.map(inline).join(', ')}]`
      : `[${value.length} items]`
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
    return entries.length <= MAX_INLINE && entries.every(([, item]) => isPlain(item))
      ? entries.map(([key, item]) => `${key} ${inline(item)}`).join(' ')
      : '{…}'
  }
  return stringifyJson(value)
}

/**
 * A value as a few short lines for the details sidebar: each field on its own line, with
 * small nested values written out, like Transform's `translation x 1 y 2 z 0`.
 */
export function detailLines(value: unknown): string[] {
  const rounded = roundDecimals(value)
  if (typeof rounded !== 'object' || rounded === null || Array.isArray(rounded)) {
    return [inline(rounded)]
  }
  const entries = Object.entries(rounded)
  if (entries.length === 0) {
    return ['{}']
  }
  const lines = entries.slice(0, MAX_FIELDS).map(([key, item]) => `${key} ${inline(item)}`)
  return entries.length > MAX_FIELDS ? [...lines, `… ${entries.length - MAX_FIELDS} more`] : lines
}
