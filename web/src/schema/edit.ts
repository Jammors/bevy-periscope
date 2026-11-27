import type { Registry, TypeRef, VariantSchema } from '@/schema/registry'

/** An enum variant to offer. `template` is a starting value for variants holding data. */
export type EnumVariant = { name: string; template?: unknown }

/** Where something sits in a reported value: field names and map keys, or list indices. */
export type ValueKey = string | number

const NUMBER_TYPES = ['float', 'int', 'uint']
const VECTOR_AXES = ['x', 'y', 'z', 'w']
const MAX_LABEL_DEPTH = 6

export function refName(ref: TypeRef | undefined) {
  return ref?.type?.$ref?.replace('#/$defs/', '')
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Serde often only changes a name's case, so this matches `primaryWeapon` to `primary_weapon`. */
export function normalizeName(name: string) {
  return name.replaceAll('_', '').toLowerCase()
}

export function defaultFor(registry: Registry, ref: TypeRef | undefined, depth = 0): unknown {
  const type = registry[refName(ref) ?? '']
  if (!type || depth > 4) {
    return null
  }
  if (type.type === 'string') return ''
  if (type.type === 'boolean') return false
  if (NUMBER_TYPES.includes(type.type ?? '')) return 0
  if (type.kind === 'Struct' && type.properties) {
    return defaultForFields(registry, type.properties, depth)
  }
  if (type.kind === 'TupleStruct' && type.prefixItems?.length === 1) {
    return defaultFor(registry, type.prefixItems[0], depth + 1)
  }
  if (type.kind === 'List') return []
  if (type.kind === 'Map') return {}
  if (type.kind === 'Enum' && type.oneOf?.[0]) {
    const { name, template } = toVariant(registry, type.oneOf[0])
    return encodeVariant(name, template)
  }
  return null
}

/** A starting value for a new component or resource, built from its schema. */
export function defaultValue(registry: Registry, typePath: string) {
  return defaultFor(registry, { type: { $ref: `#/$defs/${typePath}` } })
}

function defaultForFields(registry: Registry, properties: Record<string, TypeRef>, depth: number) {
  const fields = Object.entries(properties)
  return Object.fromEntries(
    fields.map(([name, ref]) => [name, defaultFor(registry, ref, depth + 1)]),
  )
}

export function toVariant(registry: Registry, variant: VariantSchema): EnumVariant {
  const name = variant.shortPath
  if (variant.kind === 'Struct' && variant.properties) {
    return { name, template: defaultForFields(registry, variant.properties, 0) }
  }
  if (variant.kind === 'Tuple' && variant.prefixItems) {
    const items = variant.prefixItems.map((ref) => defaultFor(registry, ref))
    return { name, template: items.length === 1 ? items[0] : items }
  }
  return { name }
}

/** Splits a reflected enum value into its variant name and any data it holds. */
export function readVariant(value: unknown): { name: string; data?: unknown } | undefined {
  if (typeof value === 'string') {
    return { name: value }
  }
  if (isObject(value) && Object.keys(value).length === 1) {
    const [[name, data]] = Object.entries(value)
    return { name, data }
  }
  return undefined
}

/** BRP writes a unit variant as its name, and any other as `{ name: data }`. */
export function encodeVariant(name: string, data?: unknown) {
  return data === undefined ? name : { [name]: data }
}

/**
 * Reads the real variant names from BRP's rejection, like "unknown variant `x`,
 * expected one of `a`, `b`". Serde renames are not in the schema, so this is the
 * only place they appear.
 */
export function expectedVariants(message: string) {
  const list = /expected (?:one of )?(.+)$/.exec(message)?.[1] ?? ''
  return [...list.matchAll(/`([^`]+)`/g)].map((match) => match[1])
}

/** Swaps schema names for serde's. Both follow declaration order, so data shapes carry over. */
export function renameVariants(variants: EnumVariant[], names: string[]): EnumVariant[] {
  const schemaVariants = variants.slice(variants.length - names.length)
  return names.map((name, i) => ({ name, template: schemaVariants[i]?.template }))
}

/**
 * Math types serialize as arrays even though the schema names their fields, so
 * this restores names like x, y and z for display. Names come from this fixed
 * order, because the schema lists them alphabetically, which is wrong for a Quat.
 */
export function labelVectors(
  registry: Registry,
  typePath: string | undefined,
  value: unknown,
  depth = 0,
): unknown {
  const type = typePath === undefined ? undefined : registry[typePath]
  if (!type || depth >= MAX_LABEL_DEPTH) {
    return value
  }
  if (type.kind === 'TupleStruct' && type.prefixItems?.length === 1) {
    return labelVectors(registry, refName(type.prefixItems[0]), value, depth + 1)
  }
  if (type.kind !== 'Struct' || !type.properties) {
    return value
  }
  const { properties } = type
  const fields = Object.keys(properties)
  if (Array.isArray(value)) {
    const isVector =
      fields.length === value.length && fields.every((field) => VECTOR_AXES.includes(field))
    return isVector ? Object.fromEntries(value.map((item, i) => [VECTOR_AXES[i], item])) : value
  }
  if (!isObject(value)) {
    return value
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      labelVectors(registry, refName(properties[key]), item, depth + 1),
    ]),
  )
}

/** BRP merges a written list into the old one, so it can grow it but never shorten it. */
export function shrinksList(before: unknown, after: unknown): boolean {
  if (Array.isArray(before) && Array.isArray(after)) {
    return (
      after.length < before.length || after.some((item, i) => shrinksList(before[i], item))
    )
  }
  if (isObject(before) && isObject(after)) {
    return Object.keys(after).some((key) => shrinksList(before[key], after[key]))
  }
  return false
}

/** Returns a copy of `root` with `value` in place of whatever is at `keys`. */
export function setAt(root: unknown, keys: ValueKey[], value: unknown): unknown {
  if (keys.length === 0) {
    return value
  }
  const [key, ...rest] = keys
  if (Array.isArray(root)) {
    return root.map((item, i) => (i === key ? setAt(item, rest, value) : item))
  }
  const object = root as Record<string, unknown>
  return { ...object, [key]: setAt(object[key], rest, value) }
}

/** The part of `root` at `keys`. */
export function getAt(root: unknown, keys: ValueKey[]): unknown {
  return keys.reduce<unknown>((value, key) => (value as Record<ValueKey, unknown> | undefined)?.[key], root)
}

/** Whether a value leaves out fields its type has, which a replacement would reset. */
export function hidesFields(
  registry: Registry,
  typePath: string | undefined,
  value: unknown,
  depth = 0,
): boolean {
  const type = typePath === undefined ? undefined : registry[typePath]
  if (!type || depth >= MAX_LABEL_DEPTH) {
    return false
  }
  if (type.kind === 'TupleStruct' && type.prefixItems?.length === 1) {
    return hidesFields(registry, refName(type.prefixItems[0]), value, depth + 1)
  }
  if (type.kind !== 'Struct' || !type.properties || !isObject(value)) {
    return false
  }
  const fields = Object.entries(type.properties)
  const keys = Object.keys(value)
  return (
    fields.length > keys.length ||
    fields.some(([name, ref]) => {
      const key = keys.find((candidate) => normalizeName(candidate) === normalizeName(name))
      return key !== undefined && hidesFields(registry, refName(ref), value[key], depth + 1)
    })
  )
}
