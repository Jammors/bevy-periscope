import type { BrpClient } from '@/brp/client'
import { stringifyJson } from '@/brp/json'
import { readResource } from '@/brp/world'

/**
 * Long enough for a reader to run after a message is written: one frame for `Update`, and a
 * few fixed steps for `FixedUpdate`, without leaving the person waiting.
 */
export const EFFECT_DELAY_MS = 400

// A report line per change, so one busy resource can't fill the form.
const MAX_CHANGES = 4

/** Each resource's value, to compare. One the app can't read, or doesn't have, is left out. */
export async function snapshot(client: BrpClient, resources: string[]) {
  const read = await Promise.all(
    resources.map(async (resource) => {
      try {
        return [resource, await readResource(client, resource)] as const
      } catch {
        return undefined
      }
    }),
  )
  return new Map<string, unknown>(read.filter((entry) => entry !== undefined))
}

const same = (a: unknown, b: unknown) => stringifyJson(a) === stringifyJson(b)

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * What changed between two values, a line each: a field's old and new value, and the items a
 * list gained, with how many it lost. A log that adds a line and drops its oldest shows as the
 * new line, which is what someone checking a message wants to see.
 */
export function changesIn(before: unknown, after: unknown, path = ''): string[] {
  if (same(before, after)) {
    return []
  }
  const at = path ? `${path} ` : ''
  if (Array.isArray(before) && Array.isArray(after)) {
    // Counted by value, so items that only moved, as in a log, aren't changes.
    const left = new Map<string, number>()
    for (const item of before) {
      left.set(stringifyJson(item), (left.get(stringifyJson(item)) ?? 0) + 1)
    }
    const added: string[] = []
    for (const item of after) {
      const text = stringifyJson(item)
      const remaining = left.get(text) ?? 0
      if (remaining > 0) left.set(text, remaining - 1)
      else added.push(`${at}+ ${text}`)
    }
    const removed = [...left.values()].reduce((sum, n) => sum + n, 0)
    return removed > 0 ? [...added, `${at}${removed} removed`] : added
  }
  if (isObject(before) && isObject(after)) {
    return Object.keys({ ...before, ...after }).flatMap((key) => {
      const inside = path ? `${path}.${key}` : key
      if (!(key in after)) return [`${inside} removed`]
      if (!(key in before)) return [`${inside}: + ${stringifyJson(after[key])}`]
      return changesIn(before[key], after[key], inside)
    })
  }
  return [`${path || 'value'}: ${stringifyJson(before)} → ${stringifyJson(after)}`]
}

export type ResourceChange = { resource: string; lines: string[]; more: number }

/** The resources whose value differs between two snapshots, with what changed in each. */
export function changedResources(before: Map<string, unknown>, after: Map<string, unknown>) {
  return [...after].flatMap(([resource, value]): ResourceChange[] => {
    const lines = changesIn(before.get(resource), value)
    if (lines.length === 0) return []
    // Additions first, since that's usually what a reader did.
    const ordered = lines.toSorted((a, b) => Number(!a.includes('+ ')) - Number(!b.includes('+ ')))
    return [{ resource, lines: ordered.slice(0, MAX_CHANGES), more: Math.max(0, lines.length - MAX_CHANGES) }]
  })
}
