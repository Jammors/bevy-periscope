import { parseJson, stringifyJson } from '@/brp/json'
import { entityLabel, parseEntityLabel } from '@/brp/world'
import {
  defaultFor,
  type EnumVariant,
  isObject,
  normalizeName,
  readVariant,
  refName,
  toVariant,
  type ValueKey,
} from '@/schema/edit'
import type { Registry, SchemaType, TypeRef } from '@/schema/registry'

/** What a node's edits write: a BRP path, and where the value written sits in the whole. */
export type WriteAt = { path: string; keys: ValueKey[] }

type NodeBase = {
  /** The name beside the value: a field, index or map key. Empty for the root and set items. */
  key: string
  /** Every key from the root, joined with dots, to name inputs and buttons. */
  label: string
  /** Where this sits in the reported value, which uses serde's names. */
  keys: ValueKey[]
  value: unknown
  /**
   * Paths can't reach into a map or set, so anything inside one writes the whole collection,
   * and anything else writes itself.
   */
  write: WriteAt
  /** Set on an `Option` holding a value, which can be cleared to null here. */
  clear?: WriteAt
}

export type MapKeyKind = 'string' | 'number' | 'entity' | 'enum' | 'other'

/** One value in the tree, read and edited in place. */
export type TreeNode = NodeBase &
  (
    | { kind: 'number'; integer: boolean; unsigned: boolean }
    | { kind: 'string' }
    | { kind: 'boolean' }
    | { kind: 'entity' }
    | { kind: 'enum'; variants: EnumVariant[]; current: string; children: TreeNode[] }
    /** A struct, tuple or fixed-size array: fields that are always there. */
    | { kind: 'fields'; children: TreeNode[] }
    | { kind: 'list' | 'set'; children: TreeNode[]; template: unknown }
    | {
        kind: 'map'
        children: TreeNode[]
        template: unknown
        keyKind: MapKeyKind
        /** The variant names an enum key can take. */
        keyVariants: string[]
      }
    /**
     * A value without a schema to go by, written as JSON. `resetsHidden` means writing it
     * also resets fields serde hides from BRP.
     */
    | { kind: 'json'; resetsHidden: boolean }
  )

export type CollectionNode = TreeNode & { kind: 'list' | 'set' | 'map' }

const NUMBER_TYPES = ['float', 'int', 'uint']
const VECTOR_AXES = ['x', 'y', 'z', 'w']
const OPTION_TYPE = 'core::option::Option<'
const ENTITY_TYPE = 'bevy_ecs::entity::Entity'
// Deep enough for any real value, and stops a self-referencing schema.
const MAX_DEPTH = 32

type Place = {
  key: string
  label: string
  path: string
  keys: ValueKey[]
  /** The map or set this is inside, if any, which its writes go through. */
  anchor?: WriteAt
  depth: number
}

function joinLabel(parent: string, child: string) {
  return parent === '' ? child : child === '' ? parent : `${parent}.${child}`
}

function child(place: Place, key: string, path: string, valueKey: ValueKey): Place {
  return {
    key,
    label: joinLabel(place.label, key),
    path,
    keys: [...place.keys, valueKey],
    anchor: place.anchor,
    depth: place.depth + 1,
  }
}

function base(place: Place, value: unknown): NodeBase {
  return {
    key: place.key,
    label: place.label,
    keys: place.keys,
    value,
    write: place.anchor ?? { path: place.path, keys: place.keys },
  }
}

function json(place: Place, value: unknown, resetsHidden = false): TreeNode {
  return { ...base(place, value), kind: 'json', resetsHidden }
}

function mapKeyKind(registry: Registry, ref: TypeRef | undefined): [MapKeyKind, string[]] {
  const name = refName(ref)
  const type = registry[name ?? '']
  if (name === ENTITY_TYPE) return ['entity', []]
  if (type?.type === 'string') return ['string', []]
  if (NUMBER_TYPES.includes(type?.type ?? '')) return ['number', []]
  if (type?.kind === 'Enum' && type.oneOf?.every((variant) => variant.kind === undefined)) {
    return ['enum', type.oneOf.map((variant) => variant.shortPath)]
  }
  return ['other', []]
}

/**
 * Builds the tree for a value from its schema. Values use serde's names but paths need
 * Rust's, and the schema only has Rust's, so a struct's fields are only reached by path
 * when their names can be matched. Anything else is edited as JSON at that point, which
 * replaces it whole.
 */
export function buildTree(registry: Registry, typePath: string | undefined, value: unknown) {
  return build(registry, typePath, value, { key: '', label: '', path: '', keys: [], depth: 0 })
}

function build(registry: Registry, typePath: string | undefined, value: unknown, place: Place): TreeNode {
  const type = typePath === undefined ? undefined : registry[typePath]
  if (!type || place.depth > MAX_DEPTH) {
    return json(place, value)
  }

  if (typePath === ENTITY_TYPE && (typeof value === 'number' || typeof value === 'bigint')) {
    return { ...base(place, value), kind: 'entity' }
  }
  if (type.type === 'string' && typeof value === 'string') {
    return { ...base(place, value), kind: 'string' }
  }
  if (type.type === 'boolean' && typeof value === 'boolean') {
    return { ...base(place, value), kind: 'boolean' }
  }
  if (NUMBER_TYPES.includes(type.type ?? '') && (typeof value === 'number' || typeof value === 'bigint')) {
    const integer = type.type !== 'float'
    return { ...base(place, value), kind: 'number', integer, unsigned: type.type === 'uint' }
  }

  if (type.kind === 'Enum' && type.oneOf) {
    return type.typePath.startsWith(OPTION_TYPE)
      ? option(registry, type, value, place)
      : (enumNode(registry, type, value, place) ?? json(place, value))
  }

  if (type.kind === 'Struct' && type.properties) {
    if (Array.isArray(value)) {
      return vector(registry, type, value, place) ?? json(place, value)
    }
    if (isObject(value)) {
      return struct(registry, type.properties, value, place) ?? json(place, value, hides(type, value))
    }
  }

  if (type.kind === 'TupleStruct' && type.prefixItems) {
    // BRP unwraps a single-field tuple, unless the type has its own serde format.
    const unwrapped = type.prefixItems.length === 1 && !type.reflectTypes?.includes('Serialize')
    if (unwrapped) {
      return build(registry, refName(type.prefixItems[0]), value, { ...place, path: `${place.path}.0` })
    }
  }
  if ((type.kind === 'TupleStruct' || type.kind === 'Tuple') && type.prefixItems) {
    const items = type.prefixItems
    if (Array.isArray(value) && value.length === items.length) {
      const children = value.map((item, i) =>
        build(registry, refName(items[i]), item, child(place, String(i), `${place.path}.${i}`, i)),
      )
      return { ...base(place, value), kind: 'fields', children }
    }
  }

  if (type.kind === 'Array' && type.items && Array.isArray(value)) {
    const children = value.map((item, i) =>
      build(registry, refName(type.items), item, child(place, String(i), `${place.path}[${i}]`, i)),
    )
    return { ...base(place, value), kind: 'fields', children }
  }

  if ((type.kind === 'List' || type.kind === 'Set') && type.items && Array.isArray(value)) {
    const set = type.kind === 'Set'
    const anchor = place.anchor ?? (set ? { path: place.path, keys: place.keys } : undefined)
    const children = value.map((item, i) =>
      build(registry, refName(type.items), item, {
        ...child(place, set ? '' : String(i), `${place.path}[${i}]`, i),
        anchor,
      }),
    )
    const template = defaultFor(registry, type.items)
    return { ...base(place, value), kind: set ? 'set' : 'list', children, template }
  }

  if (type.kind === 'Map' && type.valueType && isObject(value)) {
    const anchor = place.anchor ?? { path: place.path, keys: place.keys }
    const children = Object.entries(value).map(([key, item]) =>
      build(registry, refName(type.valueType), item, { ...child(place, key, '', key), anchor }),
    )
    const [keyKind, keyVariants] = mapKeyKind(registry, type.keyType)
    const template = defaultFor(registry, type.valueType)
    return { ...base(place, value), kind: 'map', children, template, keyKind, keyVariants }
  }

  return json(place, value)
}

/** Math types serialize as arrays even though the schema names their fields. */
function vector(registry: Registry, type: SchemaType, value: unknown[], place: Place): TreeNode | undefined {
  const fields = Object.keys(type.properties ?? {})
  if (fields.length !== value.length || !fields.every((field) => VECTOR_AXES.includes(field))) {
    return undefined
  }
  // Named in this fixed order, since the schema lists them alphabetically, which is wrong for a Quat.
  const children = value.map((item, i) => {
    const axis = VECTOR_AXES[i]
    const at = child(place, axis, `${place.path}.${axis}`, i)
    return build(registry, refName(type.properties?.[axis]), item, at)
  })
  return { ...base(place, value), kind: 'fields', children }
}

function matchField(rustNames: string[], key: string) {
  return (
    rustNames.find((name) => name === key) ??
    rustNames.find((name) => normalizeName(name) === normalizeName(key))
  )
}

function struct(
  registry: Registry,
  properties: Record<string, TypeRef>,
  value: Record<string, unknown>,
  place: Place,
): TreeNode | undefined {
  const rustNames = Object.keys(properties)
  const matched = Object.keys(value).map((key) => ({ key, rustName: matchField(rustNames, key) }))
  if (matched.some(({ rustName }) => rustName === undefined)) {
    return undefined
  }
  const children = matched.map(({ key, rustName }) => {
    const at = child(place, key, `${place.path}.${rustName}`, key)
    return build(registry, refName(properties[rustName!]), value[key], at)
  })
  return { ...base(place, value), kind: 'fields', children }
}

/** Whether a struct's JSON leaves out fields, which writing it whole would reset. */
function hides(type: SchemaType, value: Record<string, unknown>) {
  return Object.keys(type.properties ?? {}).length > Object.keys(value).length
}

/**
 * BRP writes an `Option` as its value or null. A value is edited in place through the
 * `Some` variant's field, and can be cleared, and null is typed as JSON.
 */
function option(registry: Registry, type: SchemaType, value: unknown, place: Place): TreeNode {
  const inner = type.oneOf?.find((variant) => variant.shortPath === 'Some')?.prefixItems?.[0]
  if (value === null || !inner) {
    return json(place, value)
  }
  const node = build(registry, refName(inner), value, { ...place, path: `${place.path}.0` })
  return place.anchor ? node : { ...node, clear: { path: place.path, keys: place.keys } }
}

function enumNode(registry: Registry, type: SchemaType, value: unknown, place: Place): TreeNode | undefined {
  const read = readVariant(value)
  if (!read) {
    return undefined
  }
  const variants = (type.oneOf ?? []).map((variant) => toVariant(registry, variant))
  const matchIndex = variants.findIndex(({ name }) => normalizeName(name) === normalizeName(read.name))
  let listed: EnumVariant[]
  if (matchIndex !== -1) {
    // Serde may spell it differently, so keep the spelling the app reported.
    listed = variants.map((variant, i) => (i === matchIndex ? { ...variant, name: read.name } : variant))
  } else if (type.reflectTypes?.includes('Serialize')) {
    listed = [{ name: read.name, template: read.data }, ...variants]
  } else {
    return undefined
  }
  const schema = matchIndex === -1 ? undefined : type.oneOf?.[matchIndex]
  const children = read.data === undefined ? [] : variantData(registry, schema, read.name, read.data, place)
  return { ...base(place, value), kind: 'enum', variants: listed, current: read.name, children }
}

/** The fields a variant holds, reached by path, or as JSON written through the whole enum. */
function variantData(
  registry: Registry,
  schema: NonNullable<SchemaType['oneOf']>[number] | undefined,
  name: string,
  data: unknown,
  place: Place,
): TreeNode[] {
  // Keyed like the reported value, `{ name: data }`, but labelled without the variant's name.
  const inside: Place = { ...place, keys: [...place.keys, name] }
  if (schema?.kind === 'Struct' && schema.properties && isObject(data)) {
    const node = struct(registry, schema.properties, data, inside)
    if (node?.kind === 'fields') {
      return node.children
    }
  }
  if (schema?.kind === 'Tuple' && schema.prefixItems) {
    const items = schema.prefixItems
    if (items.length === 1) {
      // BRP unwraps a single field, so it sits where the variant's data does.
      const only = { ...child(inside, '0', `${place.path}.0`, 0), keys: inside.keys }
      return [build(registry, refName(items[0]), data, only)]
    }
    if (Array.isArray(data) && data.length === items.length) {
      return data.map((item, i) =>
        build(registry, refName(items[i]), item, child(inside, String(i), `${place.path}.${i}`, i)),
      )
    }
  }
  // Written through the enum, since only it knows the variant's shape.
  const anchor = place.anchor ?? { path: place.path, keys: place.keys }
  return [json({ ...inside, key: '', label: place.label, anchor, depth: place.depth + 1 }, data)]
}

/** Every node in order, for finding one by its keys. */
export function walk(node: TreeNode): TreeNode[] {
  return 'children' in node ? [node, ...node.children.flatMap(walk)] : [node]
}

export type ParsedDraft = { ok: true; value: unknown } | { ok: false; error: string }

/**
 * JSON over several lines, like `stringifyJson(value, 2)`, except a list of plain values
 * stays on one line, so a matrix or a list of numbers isn't a line per number.
 */
export function formatJson(value: unknown, indent = ''): string {
  const inner = `${indent}  `
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item !== 'object' || item === null)) {
      return `[${value.map((item) => stringifyJson(item)).join(', ')}]`
    }
    return `[\n${value.map((item) => inner + formatJson(item, inner)).join(',\n')}\n${indent}]`
  }
  if (isObject(value)) {
    const entries = Object.entries(value)
    if (entries.length === 0) {
      return '{}'
    }
    const lines = entries.map(([key, item]) => `${inner}${JSON.stringify(key)}: ${formatJson(item, inner)}`)
    return `{\n${lines.join(',\n')}\n${indent}}`
  }
  return stringifyJson(value)
}

/** The text a value is shown as, and edited from. */
export function draftOf(node: TreeNode) {
  switch (node.kind) {
    case 'string':
      return node.value as string
    case 'number':
    case 'boolean':
      return String(node.value)
    case 'entity':
      return entityLabel(node.value as number | bigint)
    default:
      return formatJson(node.value)
  }
}

function parseNumber(node: TreeNode & { kind: 'number' }, draft: string): ParsedDraft {
  let value: unknown
  try {
    value = parseJson(draft.trim())
  } catch {
    return { ok: false, error: 'Enter a number.' }
  }
  if (typeof value !== 'number' && typeof value !== 'bigint') {
    return { ok: false, error: 'Enter a number.' }
  }
  if (node.integer && typeof value === 'number' && !Number.isInteger(value)) {
    return { ok: false, error: 'Enter a whole number.' }
  }
  if (node.unsigned && value < 0) {
    return { ok: false, error: "This field can't be negative." }
  }
  return { ok: true, value }
}

/** Reads an entity typed the way Bevy prints it, like `37v0`, or as its raw ID. */
export function parseEntity(draft: string): ParsedDraft {
  const text = draft.trim()
  const labelled = parseEntityLabel(text)
  if (labelled !== undefined) {
    return { ok: true, value: labelled }
  }
  if (/^\d+$/.test(text)) {
    const id = parseJson(text)
    return { ok: true, value: id }
  }
  return { ok: false, error: 'Enter an entity, like 37v0.' }
}

export function parseDraft(node: TreeNode, draft: string): ParsedDraft {
  switch (node.kind) {
    case 'number':
      return parseNumber(node, draft)
    case 'string':
      return { ok: true, value: draft }
    case 'boolean':
      return { ok: true, value: draft === 'true' }
    case 'entity':
      return parseEntity(draft)
    default:
      try {
        return { ok: true, value: parseJson(draft) }
      } catch {
        return { ok: false, error: 'This is not valid JSON.' }
      }
  }
}

/** A map key shown the way its type reads, such as an entity as `37v0`. */
export function keyText(node: CollectionNode, key: string) {
  if (node.kind === 'map' && node.keyKind === 'entity' && /^\d+$/.test(key)) {
    return entityLabel(BigInt(key))
  }
  return key
}

/** Reads a typed map key back into the string JSON keeps it as. */
export function parseKey(node: CollectionNode & { kind: 'map' }, text: string): ParsedDraft {
  const key = text.trim()
  if (key === '') {
    return { ok: false, error: 'Enter a key.' }
  }
  switch (node.keyKind) {
    case 'entity': {
      const parsed = parseEntity(key)
      return parsed.ok ? { ok: true, value: String(parsed.value) } : parsed
    }
    case 'number':
      return /^-?\d+(\.\d+)?$/.test(key) ? { ok: true, value: key } : { ok: false, error: 'Enter a number.' }
    case 'enum':
      return node.keyVariants.includes(key)
        ? { ok: true, value: key }
        : { ok: false, error: `Use one of ${node.keyVariants.join(', ')}.` }
    default:
      return { ok: true, value: key }
  }
}

/** A key for a new map entry that isn't taken yet, or undefined when there's no free one. */
export function newKey(node: CollectionNode & { kind: 'map' }): string | undefined {
  const taken = new Set(node.children.map(({ key }) => key))
  switch (node.keyKind) {
    case 'string': {
      let i = taken.size + 1
      while (taken.has(`key${i}`)) i++
      return `key${i}`
    }
    case 'number': {
      const numbers = [...taken].map(Number).filter(Number.isFinite)
      return String(numbers.length === 0 ? 0 : Math.max(...numbers) + 1)
    }
    case 'enum':
      return node.keyVariants.find((variant) => !taken.has(variant))
    default:
      return undefined
  }
}
