import { stringifyJson } from '@/brp/json'
import type { Registry } from '@/schema/registry'
import { buildTree, draftOf, type TreeNode } from '@/schema/tree'

/** How a piece of a preview is coloured, matching the value tree. */
export type PreviewTone = 'key' | 'number' | 'string' | 'boolean' | 'value' | 'muted'

export type PreviewPart = { text: string; tone: PreviewTone }

// A preview is one line, so past this many entries the rest are counted, not listed.
const MAX_ENTRIES = 8
// A nested struct this small reads in place, like a vector's `x 1, y 2, z 3`.
const MAX_INLINE_FIELDS = 4

const part = (text: string, tone: PreviewTone): PreviewPart => ({ text, tone })

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

function toneOf(value: unknown): PreviewTone {
  switch (typeof value) {
    case 'number':
    case 'bigint':
      return 'number'
    case 'string':
      return 'string'
    case 'boolean':
      return 'boolean'
    default:
      return 'value'
  }
}

function isLeaf(node: TreeNode) {
  return !('children' in node) || (node.kind === 'enum' && node.children.length === 0)
}

/** A single value, as the tree shows it: strings quoted, entities as `37v0`. */
function leaf(node: TreeNode): PreviewPart[] {
  switch (node.kind) {
    case 'string':
      return [part(stringifyJson(node.value), 'string')]
    case 'number':
    case 'boolean':
      return [part(draftOf(node), node.kind)]
    case 'entity':
      return [part(draftOf(node), 'value')]
    case 'enum':
      return [part(node.current, 'value')]
    default:
      // JSON on one line, since a preview has no room for more.
      return [part(stringifyJson(node.value), toneOf(node.value))]
  }
}

/** A value inside another, kept short: collections and big structs are counted. */
function nested(node: TreeNode): PreviewPart[] {
  if (isLeaf(node)) {
    return leaf(node)
  }
  switch (node.kind) {
    case 'list':
    case 'set':
      return [part(`[${count(node.children.length, 'item', 'items')}]`, 'muted')]
    case 'map':
      return [part(`{${count(node.children.length, 'entry', 'entries')}}`, 'muted')]
    case 'enum':
      return [part(node.current, 'value'), part(' {…}', 'muted')]
    case 'fields': {
      const small = node.children.length <= MAX_INLINE_FIELDS && node.children.every(isLeaf)
      if (!small) {
        return [part(`{${count(node.children.length, 'field', 'fields')}}`, 'muted')]
      }
      return [part('{', 'muted'), ...entries(node.children, ', ', leaf), part('}', 'muted')]
    }
    default:
      return leaf(node)
  }
}

/** Whether these are positions, like a list's or a tuple's, rather than names worth showing. */
function positional(children: TreeNode[]) {
  return children.every(({ key }) => /^\d*$/.test(key))
}

/** `key value` pairs, or bare values by position, the rest counted past the limit. */
function entries(
  children: TreeNode[],
  separator: string,
  show: (node: TreeNode) => PreviewPart[],
  keyed = !positional(children),
): PreviewPart[] {
  const parts: PreviewPart[] = []
  children.slice(0, MAX_ENTRIES).forEach((child, i) => {
    if (i > 0) parts.push(part(separator, 'muted'))
    if (keyed) parts.push(part(`${child.key} `, 'key'))
    parts.push(...show(child))
  })
  const hidden = children.length - MAX_ENTRIES
  if (hidden > 0) {
    parts.push(part(`${separator}+${hidden} more`, 'muted'))
  }
  return parts
}

/**
 * A one-line summary of a value, in coloured parts, built from the same tree the inspector
 * shows. Its own fields are listed, anything inside them is kept short, and an enum shows its
 * variant, then what it holds.
 */
export function previewParts(node: TreeNode): PreviewPart[] {
  switch (node.kind) {
    case 'fields':
      return node.children.length === 0 ? [part('{}', 'muted')] : entries(node.children, ' · ', nested)
    case 'map':
      // A map's keys are names even when they're numbers, like a wave number.
      return node.children.length === 0
        ? [part('{}', 'muted')]
        : entries(node.children, ' · ', nested, true)
    case 'list':
    case 'set':
      return [part('[', 'muted'), ...entries(node.children, ', ', nested, false), part(']', 'muted')]
    case 'enum':
      return node.children.length === 0
        ? leaf(node)
        : [part(node.current, 'value'), part(' ', 'muted'), ...entries(node.children, ' · ', nested)]
    default:
      return leaf(node)
  }
}

// Lines in the details sidebar, which is narrow: a few fields, one to a line.
const MAX_LINES = 5

/**
 * A value as a few short lines, for a narrow sidebar: each field on its own line, with what
 * it holds kept short as in `previewParts`. A value without named fields is one line.
 */
export function previewLines(node: TreeNode): PreviewPart[][] {
  const named =
    (node.kind === 'map' && node.children.length > 0) ||
    (node.kind === 'fields' && node.children.length > 0 && !positional(node.children))
  if (!named) {
    return [previewParts(node)]
  }
  const lines = node.children
    .slice(0, MAX_LINES)
    .map((child) => [part(`${child.key} `, 'key'), ...nested(child)])
  const hidden = node.children.length - MAX_LINES
  return hidden > 0 ? [...lines, [part(`+${hidden} more`, 'muted')]] : lines
}

function roundJson(value: unknown, decimals: number): unknown {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : Number(value.toFixed(decimals))
  }
  if (Array.isArray(value)) {
    return value.map((item) => roundJson(item, decimals))
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, roundJson(item, decimals)]))
  }
  return value
}

/**
 * A copy of a tree with long decimals rounded, for a preview of values that move, where float
 * noise like `12.500000953674316` only gets in the way. Whole numbers stay as they are.
 */
export function roundTree(node: TreeNode, decimals: number): TreeNode {
  if ('children' in node) {
    return { ...node, children: node.children.map((child) => roundTree(child, decimals)) } as TreeNode
  }
  if (node.kind === 'number' || node.kind === 'json') {
    return { ...node, value: roundJson(node.value, decimals) }
  }
  return node
}

/** The preview as plain text, for searching and titles. */
export function previewText(parts: PreviewPart[]) {
  return parts.map(({ text }) => text).join('')
}

/** A whole entity as one node, for its preview: each component by its short name. */
export function entityTree(
  registry: Registry,
  components: { typePath: string; name: string; value: unknown }[],
): TreeNode {
  const children = components.map(({ typePath, name, value }) => ({
    ...buildTree(registry, typePath, value),
    key: name,
    label: name,
  }))
  return { kind: 'fields', key: '', label: '', keys: [], value: {}, write: { path: '', keys: [] }, children }
}
