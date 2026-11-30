import type { Flow } from '@/map/dataflow'
import { fieldOutline, isEngineCrate, type Registry, type SchemaType, type TypeRef } from '@/schema/registry'

/** What a type is to the app. A type can be more than one, though it rarely is. */
export type TypeRole = 'component' | 'resource' | 'event' | 'message'

export const ROLE_LABELS: Record<TypeRole, string> = {
  component: 'Component',
  resource: 'Resource',
  event: 'Event',
  message: 'Message',
}

/**
 * A type's roles. The registry says which types are components, resources and events.
 * It doesn't say which are messages, so `messages` holds those some system reads or
 * writes, as found in the schedules.
 */
export function typeRoles(registry: Registry, typePath: string, messages: ReadonlySet<string>): TypeRole[] {
  const reflected = registry[typePath]?.reflectTypes ?? []
  const roles: TypeRole[] = []
  // Resources reflect as components too.
  if (reflected.includes('Resource')) roles.push('resource')
  else if (reflected.includes('Component')) roles.push('component')
  if (reflected.includes('Event')) roles.push('event')
  if (messages.has(typePath)) roles.push('message')
  return roles
}

export type TypeRow = { typePath: string; name: string; roles: TypeRole[]; engine: boolean }

/**
 * The types to list: those with a role, or with `everything`, every registered type, such as
 * the structs and enums that fields hold. Messages Bevy uses but doesn't register are listed
 * too, since systems still read and write them.
 */
export function typeRows(registry: Registry, messages: ReadonlySet<string>, everything = false): TypeRow[] {
  const paths = new Set([...Object.keys(registry), ...messages])
  return [...paths]
    .map((typePath) => ({
      typePath,
      name: registry[typePath]?.shortPath ?? typePath.replace(/\b\w+::/g, ''),
      roles: typeRoles(registry, typePath, messages),
      engine: isEngineCrate(registry[typePath]?.crateName ?? typePath.split('::')[0]),
    }))
    .filter(({ roles }) => everything || roles.length > 0)
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.typePath.localeCompare(b.typePath))
}

/** A field, element or variant of a type, and the type it holds if the schema names one. */
export type TypePart = { label: string; typePath?: string }

/** A variant of an enum and its fields, which unit variants don't have. */
export type VariantPart = { name: string; fields: TypePart[] }

export type TypeShape =
  | { kind: 'fields'; fields: TypePart[] }
  | { kind: 'variants'; variants: VariantPart[] }
  | { kind: 'items'; parts: TypePart[] }
  | { kind: 'value' }

function refPath(ref: TypeRef | undefined) {
  return ref?.type?.$ref?.replace('#/$defs/', '')
}

/**
 * How a type is made, from the schema: a struct's or tuple's fields, an enum's variants, a
 * list's or map's element types, or a plain value, such as a number, with no parts to show.
 */
export function typeShape(registry: Registry, typePath: string): TypeShape {
  const type: SchemaType | undefined = registry[typePath]
  if (!type) return { kind: 'value' }
  if (type.kind === 'Enum') {
    return {
      kind: 'variants',
      variants: (type.oneOf ?? []).map((variant) => ({
        name: variant.shortPath,
        fields: [
          ...Object.entries(variant.properties ?? {}).map(([label, ref]) => ({ label, typePath: refPath(ref) })),
          ...(variant.prefixItems ?? []).map((ref, i) => ({ label: String(i), typePath: refPath(ref) })),
        ],
      })),
    }
  }
  if (type.kind === 'Struct' || type.kind === 'TupleStruct' || type.kind === 'Tuple') {
    return { kind: 'fields', fields: fieldOutline(registry, typePath).map(({ name, typePath: held }) => ({ label: name, typePath: held })) }
  }
  const parts: TypePart[] = [
    ...(type.keyType ? [{ label: 'Keys', typePath: refPath(type.keyType) }] : []),
    ...(type.valueType ? [{ label: 'Values', typePath: refPath(type.valueType) }] : []),
    ...(type.items ? [{ label: 'Items', typePath: refPath(type.items) }] : []),
  ]
  return parts.length > 0 ? { kind: 'items', parts } : { kind: 'value' }
}

/** The systems in one schedule that read or write a type. */
export type ScheduleUse = {
  schedule: string
  /** The type's name in that schedule's data flow, for selecting it on the Systems tab. */
  node: string
  readers: string[]
  writers: string[]
}

/**
 * Which systems read and write a type, in each schedule that uses it. A message is used
 * through its queue, `Messages<T>`, which is what the systems read and write.
 */
export function scheduleUses(flows: { schedule: string; flow: Flow }[], typePath: string): ScheduleUse[] {
  return flows.flatMap(({ schedule, flow }) => {
    const node = flow.types.find(({ name, message }) => name === typePath || message === typePath)
    return node && (node.readers.length > 0 || node.writers.length > 0)
      ? [{ schedule, node: node.name, readers: node.readers, writers: node.writers }]
      : []
  })
}

/** Message types some system reads or writes, from every schedule's data flow. */
export function messagesIn(flows: { flow: Flow }[]): Set<string> {
  return new Set(flows.flatMap(({ flow }) => flow.types.flatMap(({ message }) => (message ? [message] : []))))
}
