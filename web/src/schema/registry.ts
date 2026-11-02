/** One entry from `registry.schema`. */
export type SchemaType = {
  shortPath: string
  typePath: string
  kind: string
  /** The JSON type, such as `uint` for a primitive. */
  type?: string
  crateName?: string
  reflectTypes?: string[]
  properties?: Record<string, TypeRef>
  prefixItems?: TypeRef[]
  /** The element type of a list. */
  items?: TypeRef
  /** The value type of a map. */
  valueType?: TypeRef
  oneOf?: VariantSchema[]
  componentInfo?: { mutable?: boolean }
}

/** One enum variant. Unit variants have no `kind`. */
export type VariantSchema = {
  shortPath: string
  kind?: string
  properties?: Record<string, TypeRef>
  prefixItems?: TypeRef[]
}

/** A reference to another type, like `{ type: { $ref: '#/$defs/f32' } }`. */
export type TypeRef = { type?: { $ref?: string } }

export type Registry = Record<string, SchemaType | undefined>

export type CrateGroup<T> = { crate: string; engine: boolean; items: T[] }

/** A short uppercase tag for a type's kind, such as `STRUCT`. */
export function kindLabel(registry: Registry, typePath: string) {
  const kind = registry[typePath]?.kind ?? 'Unknown'
  return (kind === 'TupleStruct' ? 'Tuple' : kind).toUpperCase()
}

export function shortName(registry: Registry, typePath: string) {
  return registry[typePath]?.shortPath ?? typePath
}

/** Case-insensitive search of a type's short name and full path. */
export function matchesName(registry: Registry, typePath: string, search: string) {
  const text = search.trim().toLowerCase()
  return (
    typePath.toLowerCase().includes(text) ||
    shortName(registry, typePath).toLowerCase().includes(text)
  )
}

/**
 * Whether a crate looks like part of Bevy. BRP doesn't report who owns a type,
 * so third-party plugins named `bevy_*` also count as engine crates.
 */
export function isEngineCrate(crate: string) {
  return crate === 'bevy' || crate.startsWith('bevy_')
}

/** Groups items by the crate defining them, with non-engine crates first. */
export function groupByCrate<T extends { typePath: string }>(registry: Registry, items: T[]) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const crate = registry[item.typePath]?.crateName ?? item.typePath.split('::')[0]
    groups.set(crate, [...(groups.get(crate) ?? []), item])
  }
  return [...groups]
    .map(([crate, grouped]): CrateGroup<T> => ({
      crate,
      engine: isEngineCrate(crate),
      items: grouped,
    }))
    .toSorted((a, b) => Number(a.engine) - Number(b.engine) || a.crate.localeCompare(b.crate))
}

function referencedTypes(schema: unknown): string[] {
  if (typeof schema !== 'object' || schema === null) {
    return []
  }
  return Object.entries(schema).flatMap(([key, value]) =>
    key === '$ref' && typeof value === 'string'
      ? [value.replace('#/$defs/', '')]
      : referencedTypes(value),
  )
}

/**
 * Whether BRP can read a type's values. One unserializable field makes the whole
 * type unreadable, and `world.query` only shows this by leaving the value out.
 * An enum depends on its active variant, such as `None`, so it is assumed readable.
 */
export function canSerialize(registry: Registry, typePath: string, seen = new Set<string>()): boolean {
  const type = registry[typePath]
  if (!type || type.kind === 'Enum' || type.reflectTypes?.includes('Serialize') || seen.has(typePath)) {
    return true
  }
  if (type.kind === 'Value') {
    return false
  }
  seen.add(typePath)
  return referencedTypes(type).every((reference) => canSerialize(registry, reference, seen))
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

const PICKER_LIMIT = 60

/** Component types matching a search, by crate with the app's own first, within a limit. */
export function pickerGroups(registry: Registry, search: string) {
  const matches = componentTypes(registry).filter(({ typePath }) =>
    matchesName(registry, typePath, search),
  )
  const groups: CrateGroup<SchemaType>[] = []
  let room = PICKER_LIMIT
  for (const group of groupByCrate(registry, matches)) {
    const items = group.items.slice(0, room)
    if (items.length > 0) {
      groups.push({ ...group, items })
      room -= items.length
    }
  }
  return { groups, hidden: matches.length - (PICKER_LIMIT - room) }
}

/** Finds a component by its full path, or by a short name that only one type uses. */
export function resolveComponent(registry: Registry, name: string) {
  const matches = componentTypes(registry).filter(
    (type) => type.typePath === name || type.shortPath === name,
  )
  return matches.length === 1 ? matches[0].typePath : undefined
}
