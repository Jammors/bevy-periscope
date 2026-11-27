import { parseJson } from '@/brp/json'
import { type EntityId, entityLabel, type EntitySummary, parseEntityLabel } from '@/brp/world'

/** How an entity reads when picking one: its name, then the ID Bevy prints, like `Unit 3 · 61v0`. */
export function entityOption({ id, name }: EntitySummary) {
  return `${name ?? 'Unnamed'} · ${entityLabel(id)}`
}

const ENDS_WITH_LABEL = /(\d+v\d+)\s*$/

/**
 * Finds the entity meant by what was typed: a suggestion, an ID as Bevy prints it (`61v0`) or
 * as a raw number, or a name that only one entity has.
 */
export function resolveEntity(entities: EntitySummary[], text: string): EntityId | undefined {
  const typed = text.trim()
  if (!typed) return undefined
  const label = ENDS_WITH_LABEL.exec(typed)?.[1]
  if (label) return parseEntityLabel(label)
  if (/^\d+$/.test(typed)) return parseJson(typed) as EntityId
  const named = entities.filter(({ name }) => name?.toLowerCase() === typed.toLowerCase())
  return named.length === 1 ? named[0].id : undefined
}

/** The entity a value holds, as it reads when picking one, or empty when it holds none. */
export function describeEntity(entities: EntitySummary[], value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'bigint') return ''
  const known = entities.find(({ id }) => BigInt(id) === BigInt(value))
  return known ? entityOption(known) : entityLabel(value)
}
