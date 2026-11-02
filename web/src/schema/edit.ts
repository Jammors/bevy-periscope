import { parseJson, stringifyJson } from '@/brp/json'
import type { Registry, SchemaType, TypeRef, VariantSchema } from '@/schema/registry'

/** An enum variant to offer. `template` is a starting value for variants holding data. */
export type EnumVariant = { name: string; template?: unknown }

/** One thing a user can edit, and the BRP path that writes it. */
export type EditableField = { label: string; path: string } & (
  | { kind: 'number'; value: number | bigint; integer: boolean; unsigned: boolean }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'enum'; value: unknown; variants: EnumVariant[]; current: string }
  /** `resetsHidden` means a write also resets fields that serde hides from BRP. */
  | { kind: 'json'; value: unknown; resetsHidden: boolean }
)

type SchemaTypeWithVariants = SchemaType & { oneOf: VariantSchema[] }

const OPTION_TYPE = 'core::option::Option'

export type ParsedDraft = { ok: true; value: unknown } | { ok: false; error: string }

const NUMBER_TYPES = ['float', 'int', 'uint']

function refName(ref: TypeRef | undefined) {
  return ref?.type?.$ref?.replace('#/$defs/', '')
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Serde often only changes a name's case, so this matches `primaryWeapon` to `primary_weapon`. */
function normalizeName(name: string) {
  return name.replaceAll('_', '').toLowerCase()
}

function defaultFor(registry: Registry, ref: TypeRef | undefined, depth = 0): unknown {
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

function toVariant(registry: Registry, variant: VariantSchema): EnumVariant {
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

function enumField(
  registry: Registry,
  type: SchemaTypeWithVariants,
  value: unknown,
  path: string,
  label: string,
): EditableField | undefined {
  const read = readVariant(value)
  if (!read || type.typePath.startsWith(OPTION_TYPE)) {
    return undefined
  }
  const variants = type.oneOf.map((variant) => toVariant(registry, variant))
  const match = variants.find(({ name }) => normalizeName(name) === normalizeName(read.name))
  if (match) {
    // Serde may spell it differently, so keep the spelling the app reported.
    const spelled = variants.map((variant) =>
      variant === match ? { ...variant, name: read.name } : variant,
    )
    return { kind: 'enum', label, path, value, variants: spelled, current: read.name }
  }
  if (!type.reflectTypes?.includes('Serialize')) {
    return undefined
  }
  const renamed = { name: read.name, template: read.data }
  return { kind: 'enum', label, path, value, variants: [renamed, ...variants], current: read.name }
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

function joinLabel(parent: string, child: string) {
  return parent === '' ? child : `${parent}.${child}`
}

/**
 * Lists the editable fields of a value. Values use serde's names but paths need
 * Rust's, and the schema only has Rust's. A field is therefore only editable by
 * path when its name can be matched. Otherwise the whole value is edited as JSON,
 * which replaces it entirely and so resets any field serde skips.
 */
export function editableFields(
  registry: Registry,
  typePath: string | undefined,
  value: unknown,
  path = '',
  label = '',
): EditableField[] {
  const type = typePath === undefined ? undefined : registry[typePath]
  const asJson = (resetsHidden = false): EditableField[] => [
    { kind: 'json', label, path, value, resetsHidden },
  ]
  if (!type) {
    return asJson()
  }

  if (type.type === 'string' && typeof value === 'string') {
    return [{ kind: 'string', label, path, value }]
  }
  if (type.type === 'boolean' && typeof value === 'boolean') {
    return [{ kind: 'boolean', label, path, value }]
  }
  if (
    NUMBER_TYPES.includes(type.type ?? '') &&
    (typeof value === 'number' || typeof value === 'bigint')
  ) {
    const integer = type.type !== 'float'
    return [{ kind: 'number', label, path, value, integer, unsigned: type.type === 'uint' }]
  }

  if (type.kind === 'Enum' && type.oneOf) {
    const field = enumField(registry, type as SchemaTypeWithVariants, value, path, label)
    return field ? [field] : asJson()
  }

  if (type.kind === 'Struct' && type.properties && isObject(value)) {
    const rustNames = Object.keys(type.properties)
    const keys = Object.keys(value)
    const matched = keys.map((key) => ({
      key,
      rustName:
        rustNames.find((name) => name === key) ??
        rustNames.find((name) => normalizeName(name) === normalizeName(key)),
    }))
    if (matched.some(({ rustName }) => rustName === undefined)) {
      return asJson(rustNames.length > keys.length)
    }
    return matched.flatMap(({ key, rustName }) =>
      editableFields(
        registry,
        refName(type.properties?.[rustName!]),
        value[key],
        `${path}.${rustName}`,
        joinLabel(label, key),
      ),
    )
  }

  if (type.kind === 'TupleStruct' && type.prefixItems) {
    // BRP unwraps a single-field tuple, unless the type has its own serde format.
    const unwrapped = type.prefixItems.length === 1 && !type.reflectTypes?.includes('Serialize')
    if (unwrapped) {
      return editableFields(registry, refName(type.prefixItems[0]), value, `${path}.0`, label)
    }
    if (Array.isArray(value) && value.length === type.prefixItems.length) {
      return value.flatMap((item, i) =>
        editableFields(
          registry,
          refName(type.prefixItems?.[i]),
          item,
          `${path}.${i}`,
          joinLabel(label, String(i)),
        ),
      )
    }
  }

  return asJson()
}

export function initialDraft(field: EditableField) {
  switch (field.kind) {
    case 'enum':
      return field.current
    case 'number':
      return String(field.value)
    case 'string':
      return field.value
    case 'boolean':
      return String(field.value)
    case 'json':
      return stringifyJson(field.value, 2)
  }
}

function parseNumber(field: EditableField & { kind: 'number' }, draft: string): ParsedDraft {
  let value: unknown
  try {
    value = parseJson(draft.trim())
  } catch {
    return { ok: false, error: 'Enter a number.' }
  }
  if (typeof value !== 'number' && typeof value !== 'bigint') {
    return { ok: false, error: 'Enter a number.' }
  }
  if (field.integer && typeof value === 'number' && !Number.isInteger(value)) {
    return { ok: false, error: 'Enter a whole number.' }
  }
  if (field.unsigned && value < 0) {
    return { ok: false, error: "This field can't be negative." }
  }
  return { ok: true, value }
}

export function parseDraft(field: EditableField, draft: string): ParsedDraft {
  switch (field.kind) {
    case 'enum':
      return { ok: true, value: draft }
    case 'number':
      return parseNumber(field, draft)
    case 'string':
      return { ok: true, value: draft }
    case 'boolean':
      return { ok: true, value: draft === 'true' }
    case 'json':
      try {
        return { ok: true, value: parseJson(draft) }
      } catch {
        return { ok: false, error: 'This is not valid JSON.' }
      }
  }
}
