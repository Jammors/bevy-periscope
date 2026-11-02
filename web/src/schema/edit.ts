import { parseJson, stringifyJson } from '@/brp/json'
import type { Registry, SchemaType, TypeRef, VariantSchema } from '@/schema/registry'

/** An enum variant to offer. `template` is a starting value for variants holding data. */
export type EnumVariant = { name: string; template?: unknown }

type FieldBase = {
  label: string
  /** The BRP path that writes this field, which uses Rust's names. */
  path: string
  /** Where this field sits in the reported value, which uses serde's names. */
  keys: ValueKey[]
}

export type ValueKey = string | number

/** A field edited as a single piece of text. */
export type ScalarField = FieldBase &
  (
    | { kind: 'number'; value: number | bigint; integer: boolean; unsigned: boolean }
    | { kind: 'string'; value: string }
    | { kind: 'boolean'; value: boolean }
    | { kind: 'enum'; value: unknown; variants: EnumVariant[]; current: string }
    /** `resetsHidden` means a write also resets fields that serde hides from BRP. */
    | { kind: 'json'; value: unknown; resetsHidden: boolean }
  )

/** A list or map edited row by row. `row` describes each row's value. */
export type CollectionField = FieldBase & { row: ScalarField; template: unknown } & (
    | { kind: 'list'; value: unknown[] }
    | { kind: 'map'; value: Record<string, unknown> }
  )

/** One thing a user can edit. */
export type EditableField = ScalarField | CollectionField

/** A row of a list or map editor. `key` is only used by maps. */
export type CollectionRow = { key: string; draft: string }

type SchemaTypeWithVariants = SchemaType & { oneOf: VariantSchema[] }

const OPTION_TYPE = 'core::option::Option'

export type ParsedDraft = { ok: true; value: unknown } | { ok: false; error: string }

const NUMBER_TYPES = ['float', 'int', 'uint']
const VECTOR_AXES = ['x', 'y', 'z', 'w']
const MAX_LABEL_DEPTH = 6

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
  keys: ValueKey[],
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
    return { kind: 'enum', label, path, keys, value, variants: spelled, current: read.name }
  }
  if (!type.reflectTypes?.includes('Serialize')) {
    return undefined
  }
  const renamed = { name: read.name, template: read.data }
  return {
    kind: 'enum',
    label,
    path,
    keys,
    value,
    variants: [renamed, ...variants],
    current: read.name,
  }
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

/** Picks how to edit the rows of a collection. Text and numbers get a plain input. */
function rowOf(registry: Registry, ref: TypeRef) {
  const template = defaultFor(registry, ref)
  const fields = editableFields(registry, refName(ref), template)
  const [only] = fields
  const plain =
    fields.length === 1 && only.keys.length === 0 && ['string', 'number'].includes(only.kind)
  return { row: plain ? (only as ScalarField) : wholeValueField(template), template }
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
  keys: ValueKey[] = [],
): EditableField[] {
  const type = typePath === undefined ? undefined : registry[typePath]
  const asJson = (resetsHidden = false): EditableField[] => [
    { kind: 'json', label, path, keys, value, resetsHidden },
  ]
  if (!type) {
    return asJson()
  }

  if (type.type === 'string' && typeof value === 'string') {
    return [{ kind: 'string', label, path, keys, value }]
  }
  if (type.type === 'boolean' && typeof value === 'boolean') {
    return [{ kind: 'boolean', label, path, keys, value }]
  }
  if (
    NUMBER_TYPES.includes(type.type ?? '') &&
    (typeof value === 'number' || typeof value === 'bigint')
  ) {
    const integer = type.type !== 'float'
    return [{ kind: 'number', label, path, keys, value, integer, unsigned: type.type === 'uint' }]
  }

  if (type.kind === 'Enum' && type.oneOf) {
    const field = enumField(registry, type as SchemaTypeWithVariants, value, path, label, keys)
    return field ? [field] : asJson()
  }

  if (type.kind === 'Struct' && type.properties && isObject(value)) {
    const rustNames = Object.keys(type.properties)
    const reported = Object.keys(value)
    const matched = reported.map((key) => ({
      key,
      rustName:
        rustNames.find((name) => name === key) ??
        rustNames.find((name) => normalizeName(name) === normalizeName(key)),
    }))
    if (matched.some(({ rustName }) => rustName === undefined)) {
      return asJson(rustNames.length > reported.length)
    }
    return matched.flatMap(({ key, rustName }) =>
      editableFields(
        registry,
        refName(type.properties?.[rustName!]),
        value[key],
        `${path}.${rustName}`,
        joinLabel(label, key),
        [...keys, key],
      ),
    )
  }

  if (type.kind === 'TupleStruct' && type.prefixItems) {
    // BRP unwraps a single-field tuple, unless the type has its own serde format.
    const unwrapped = type.prefixItems.length === 1 && !type.reflectTypes?.includes('Serialize')
    if (unwrapped) {
      return editableFields(registry, refName(type.prefixItems[0]), value, `${path}.0`, label, keys)
    }
    if (Array.isArray(value) && value.length === type.prefixItems.length) {
      return value.flatMap((item, i) =>
        editableFields(
          registry,
          refName(type.prefixItems?.[i]),
          item,
          `${path}.${i}`,
          joinLabel(label, String(i)),
          [...keys, i],
        ),
      )
    }
  }

  if (type.kind === 'List' && type.items && Array.isArray(value)) {
    return [{ kind: 'list', label, path, keys, value, ...rowOf(registry, type.items) }]
  }
  if (type.kind === 'Map' && type.valueType && isObject(value)) {
    return [{ kind: 'map', label, path, keys, value, ...rowOf(registry, type.valueType) }]
  }

  return asJson()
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

/** Edits a value as a whole, for types that can't be changed field by field. */
export function wholeValueField(value: unknown): ScalarField {
  return { kind: 'json', label: '', path: '', keys: [], value, resetsHidden: false }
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

export function collectionRows(field: CollectionField): CollectionRow[] {
  const entries =
    field.kind === 'list' ? field.value.map((item) => ['', item] as const) : Object.entries(field.value)
  return entries.map(([key, item]) => ({ key, draft: rowDraft(field, item) }))
}

export function rowDraft(field: CollectionField, value: unknown) {
  return initialDraft({ ...field.row, value } as ScalarField)
}

/** Turns a collection's rows back into the list or map they stand for. */
export function parseCollection(field: CollectionField, rows: CollectionRow[]): ParsedDraft {
  const values: unknown[] = []
  for (const [i, { key, draft }] of rows.entries()) {
    const parsed = parseDraft(field.row, draft)
    if (!parsed.ok) {
      return { ok: false, error: `${field.kind === 'map' ? key : `Item ${i + 1}`}: ${parsed.error}` }
    }
    values.push(parsed.value)
  }
  if (field.kind === 'list') {
    return { ok: true, value: values }
  }
  if (new Set(rows.map(({ key }) => key)).size < rows.length) {
    return { ok: false, error: 'Each key can only appear once.' }
  }
  return { ok: true, value: Object.fromEntries(rows.map(({ key }, i) => [key, values[i]])) }
}

export function initialDraft(field: ScalarField) {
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

function parseNumber(field: ScalarField & { kind: 'number' }, draft: string): ParsedDraft {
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

export function parseDraft(field: ScalarField, draft: string): ParsedDraft {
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
