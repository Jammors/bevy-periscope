/** One entry from `registry.schema`. Milestone 4 will read more of its fields. */
export type SchemaType = {
  shortPath: string
  typePath: string
  kind: string
  reflectTypes?: string[]
}

export type Registry = Record<string, SchemaType | undefined>

export function shortName(registry: Registry, typePath: string) {
  return registry[typePath]?.shortPath ?? typePath
}

/** Registered component types, sorted by short name. Resources also reflect as components. */
export function componentTypes(registry: Registry) {
  return Object.values(registry)
    .filter((type): type is SchemaType => {
      const reflected = type?.reflectTypes ?? []
      return reflected.includes('Component') && !reflected.includes('Resource')
    })
    .toSorted((a, b) => a.shortPath.localeCompare(b.shortPath))
}

/** Finds a component by its full path, or by a short name that only one type uses. */
export function resolveComponent(registry: Registry, name: string) {
  const matches = componentTypes(registry).filter(
    (type) => type.typePath === name || type.shortPath === name,
  )
  return matches.length === 1 ? matches[0].typePath : undefined
}
