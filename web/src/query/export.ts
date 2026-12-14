import { stringifyJson } from '@/brp/json'
import { entityLabel, NAME_COMPONENT, type QueryRow } from '@/brp/world'
import type { Query } from '@/query/model'
import { type Registry, shortName } from '@/schema/registry'

export type ExportFormat = 'json' | 'csv'

function nameOf(row: QueryRow) {
  const name = row.components[NAME_COMPONENT]
  return typeof name === 'string' ? name : undefined
}

/** The query's columns, without Name, which every export already has. */
function columnsOf(query: Query) {
  return query.columns.filter((typePath) => typePath !== NAME_COMPONENT)
}

/**
 * Rows as JSON: each entity as Bevy prints it and as its raw ID, its name, and its column
 * values and Has answers keyed by type path, so nothing is lost to short names.
 */
export function toJson(rows: QueryRow[], query: Query) {
  const columns = columnsOf(query)
  const exported = rows.map((row) => {
    const name = nameOf(row)
    return {
      entity: entityLabel(row.entity),
      id: row.entity,
      ...(name !== undefined && { name }),
      ...(columns.length > 0 && {
        components: Object.fromEntries(columns.map((typePath) => [typePath, row.components[typePath] ?? null])),
      }),
      ...(query.has.length > 0 && {
        has: Object.fromEntries(query.has.map((typePath) => [typePath, row.has?.[typePath] ?? false])),
      }),
    }
  })
  return stringifyJson(exported, 2)
}

/**
 * Text a spreadsheet would run as a formula, such as a player naming themselves `=HYPERLINK(…)`.
 * Some spreadsheets skip leading spaces first, so `  =1+1` counts too.
 */
const FORMULA_START = /^\s*[=+\-@]|^[\t\r]/

function csvCell(value: unknown) {
  // Only text is guarded, so a negative number stays a number.
  const text =
    value === undefined || value === null
      ? ''
      : typeof value === 'string'
        ? value.replace(FORMULA_START, "'$&")
        : stringifyJson(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Rows as CSV, with the same columns as the results table. Values that aren't text are JSON. */
export function toCsv(rows: QueryRow[], query: Query, registry: Registry) {
  const columns = columnsOf(query)
  const header = [
    'Entity',
    'Name',
    ...columns.map((typePath) => shortName(registry, typePath)),
    ...query.has.map((typePath) => `Has ${shortName(registry, typePath)}`),
  ]
  const lines = rows.map((row) => [
    entityLabel(row.entity),
    nameOf(row),
    ...columns.map((typePath) => row.components[typePath]),
    ...query.has.map((typePath) => (row.has?.[typePath] ? 'Yes' : 'No')),
  ])
  // CRLF, as CSV asks, which spreadsheets read best.
  return [header, ...lines].map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** A file name from the saved query's name, if there is one, and the time. */
export function exportFileName(name: string | undefined, format: ExportFormat, now = new Date()) {
  const slug = (name ?? 'query').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'query'
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `periscope-${slug}-${stamp}.${format}`
}

/** Saves text as a file, through the browser's download. */
export function download(fileName: string, text: string, format: ExportFormat) {
  const type = format === 'json' ? 'application/json' : 'text/csv'
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  // Kept a moment, since some browsers start reading it only after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
