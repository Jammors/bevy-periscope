/** One entry from `registry.schema`. Milestone 4 will read more of its fields. */
export type SchemaType = {
  shortPath: string
  typePath: string
  kind: string
}

export type Registry = Record<string, SchemaType | undefined>

export function shortName(registry: Registry, typePath: string) {
  return registry[typePath]?.shortPath ?? typePath
}
