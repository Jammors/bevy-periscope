import { stringifyJson } from '@/brp/json'

const MAX_ITEMS = 3

function previewItem(value: unknown) {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    return `[${value.length}]`
  }
  return typeof value === 'object' && value !== null ? '{…}' : stringifyJson(value)
}

/** A one-line summary of a reflected value, for a collapsed row. */
export function valuePreview(value: unknown) {
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ITEMS).map(previewItem).join(', ')
    return value.length > MAX_ITEMS ? `[${items}, …]` : `[${items}]`
  }
  if (typeof value !== 'object' || value === null) {
    return previewItem(value)
  }
  const entries = Object.entries(value)
  const shown = entries.slice(0, MAX_ITEMS).map(([key, item]) => `${key} ${previewItem(item)}`)
  return [...shown, ...(entries.length > MAX_ITEMS ? ['…'] : [])].join(' · ')
}
