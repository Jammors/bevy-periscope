import { columnsOf, type Field, type Query } from '@/query/model'
import { shortName, type Registry } from '@/schema/registry'

function fieldName(registry: Registry, { component, path }: Field) {
  const name = shortName(registry, component)
  return path === '' ? name : `${name}.${path}`
}

function tuple(items: string[]) {
  return items.length === 1 ? items[0] : `(${items.join(', ')})`
}

/**
 * Writes a query as the Bevy `Query` type that matches the same entities, such as
 * `Query<(Entity, &Health), With<Unit>>`. Each column is `&T`, and a component the query
 * needs without showing it, such as a marker, is `With<T>`. Value filters and sorting
 * have no place in the type, so they follow as comments.
 */
export function toRust(query: Query, registry: Registry) {
  const name = (typePath: string) => shortName(registry, typePath)
  const columns = columnsOf(query, registry)
  const data = ['Entity', ...columns.map((typePath) => `&${name(typePath)}`)]
  // A component fetched as `&T` already requires it, so `With<T>` would say it twice.
  const filters = [
    ...query.with.filter((typePath) => !columns.includes(typePath)).map((typePath) => `With<${name(typePath)}>`),
    ...query.without.map((typePath) => `Without<${name(typePath)}>`),
  ]
  const lines = [`Query<${tuple(data)}${filters.length > 0 ? `, ${tuple(filters)}` : ''}>`]
  for (const filter of query.filters) {
    lines.push(`// then keep ${fieldName(registry, filter)} ${filter.operator} ${filter.value}`)
  }
  if (query.sort) {
    lines.push(`// sorted by ${fieldName(registry, query.sort)}, ${query.sort.descending ? 'highest' : 'lowest'} first`)
  }
  return lines.join('\n')
}
