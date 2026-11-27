import { entityLabel, type EntityId, type HierarchyRow } from '@/brp/world'

export const PAGE_SIZE = 50
// Two lines: the name, then the entity and how many children it has.
export const ROW_HEIGHT = 56
export const NODE_HEIGHT = 46
// Room between columns for the lines joining them.
export const COLUMN_GAP = 48
// Narrow enough for short names, and wide enough for the line under the name.
export const MIN_NODE_WIDTH = 160
/** Names longer than this are cut in the middle, keeping both ends. */
export const MAX_NAME_CHARS = 40
// A character of a name at 13px averages about 0.45rem. Capitals take more, so CSS still
// clips the rare name that runs over.
const CHAR_WIDTH = 7.2
// The line under the name is monospace at 11px, which measures 7px a character in Geist Mono.
const META_CHAR_WIDTH = 7
// The node's padding, the button that opens and closes it, and the borders, with a little
// slack for rounding.
const NODE_CHROME = 16 + 28 + 6

const collator = new Intl.Collator(undefined, { numeric: true })

export type TreeNode = {
  key: string
  id: EntityId
  name?: string
  parentKey?: string
  children: TreeNode[]
}

export type TreeStats = { entities: number; roots: number; deepest: number; widest: number }

function byName(a: TreeNode, b: TreeNode) {
  return collator.compare(a.name ?? a.key, b.name ?? b.key)
}

/** Links rows into trees. A parent outside the rows makes its child a root. */
export function buildForest(rows: HierarchyRow[]) {
  const nodes = new Map<string, TreeNode>()
  for (const { id, name } of rows) {
    nodes.set(String(id), { key: String(id), id, name, children: [] })
  }

  const roots: TreeNode[] = []
  for (const { id, parent } of rows) {
    const node = nodes.get(String(id))!
    const parentNode = parent === undefined ? undefined : nodes.get(String(parent))
    if (parentNode) {
      node.parentKey = parentNode.key
      parentNode.children.push(node)
    } else {
      roots.push(node)
    }
  }

  for (const node of nodes.values()) {
    node.children.sort(byName)
  }
  return { roots: roots.sort(byName), nodes }
}

export function summarize(roots: TreeNode[]): TreeStats {
  const stats: TreeStats = { entities: 0, roots: roots.length, deepest: 0, widest: 0 }
  const stack = roots.map((node) => ({ node, depth: 1 }))
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!
    stats.entities += 1
    stats.deepest = Math.max(stats.deepest, depth)
    stats.widest = Math.max(stats.widest, node.children.length)
    // A loop, since spreading a parent's 100k+ children into push overflows Chrome's stack.
    for (const child of node.children) {
      stack.push({ node: child, depth: depth + 1 })
    }
  }
  return stats
}

/** The keys of a node and everything above it, which the map highlights. */
export function pathTo(nodes: Map<string, TreeNode>, key: string | undefined) {
  const path = new Set<string>()
  let current = key === undefined ? undefined : nodes.get(key)
  while (current && !path.has(current.key)) {
    path.add(current.key)
    current = current.parentKey === undefined ? undefined : nodes.get(current.parentKey)
  }
  return path
}

/** The name shown for a node: Unnamed without one, and cut in the middle past the limit. */
export function displayName(node: TreeNode) {
  return middleTruncate(node.name ?? 'Unnamed', MAX_NAME_CHARS)
}

/**
 * Cuts text in the middle, keeping more of the start than the end. Siblings often share a
 * start and differ at the end, like `Dungeon Level 1` to `8`, so the end tells them apart.
 */
export function middleTruncate(text: string, max: number) {
  const chars = [...text]
  if (chars.length <= max) {
    return text
  }
  const kept = max - 1
  const start = Math.ceil(kept * 0.55)
  const head = chars.slice(0, start).join('').trimEnd()
  const tail = chars.slice(chars.length - (kept - start)).join('').trimStart()
  return `${head}…${tail}`
}

/** The line under a node's name: its entity, and how many children it has. */
export function metaText(node: TreeNode) {
  const count = node.children.length
  const children = count === 0 ? '' : count === 1 ? ' · 1 child' : ` · ${count} children`
  return `${entityLabel(node.id)}${children}`
}

/** How wide a node needs to be for a name, and a line under it, this long. */
export function nodeWidth(chars: number, metaChars = 0) {
  const text = Math.max(chars * CHAR_WIDTH, metaChars * META_CHAR_WIDTH)
  return Math.max(MIN_NODE_WIDTH, Math.ceil(text) + NODE_CHROME)
}

export type PlacedNode = { node: TreeNode; x: number; y: number; width: number }
export type PlacedMore = { parentKey: string; hidden: number; x: number; y: number; width: number }
type Point = { depth: number; y: number; key?: string }

/** A line from the right edge of a parent to the left edge of its child. */
export type Edge = { from: { x: number; y: number }; to: { x: number; y: number }; toKey: string }

export type TreeLayout = {
  nodes: PlacedNode[]
  more: PlacedMore[]
  edges: Edge[]
  width: number
  height: number
}

/** The key that groups root nodes when counting how many are shown. */
export const ROOT_GROUP = ''

/**
 * Places visible nodes left to right. Each leaf takes the next row and a parent
 * lines up with its first child, which keeps roots in view on long branches. Each column
 * is as wide as the longest name shown in it, up to the limit, so names aren't clipped.
 */
export function layoutTree(
  roots: TreeNode[],
  expanded: Set<string>,
  shown: Map<string, number>,
): TreeLayout {
  // Placed by depth first, since a column's width depends on every name shown in it.
  const nodes: { node: TreeNode; depth: number; y: number }[] = []
  const more: { parentKey: string; hidden: number; depth: number; y: number }[] = []
  const links: { from: Point; to: Point }[] = []
  const chars: number[] = []
  const metaChars: number[] = []
  let row = 0

  function placeGroup(group: string, items: TreeNode[], depth: number) {
    const limit = shown.get(group) ?? PAGE_SIZE
    const visible: Point[] = items.slice(0, limit).map((node) => place(node, depth))
    if (items.length > limit) {
      const y = row * ROW_HEIGHT
      more.push({ parentKey: group, hidden: items.length - limit, depth, y })
      visible.push({ depth, y })
      row += 1
    }
    return visible
  }

  function place(node: TreeNode, depth: number): Point {
    chars[depth] = Math.max(chars[depth] ?? 0, [...displayName(node)].length)
    metaChars[depth] = Math.max(metaChars[depth] ?? 0, metaText(node).length)
    const open = expanded.has(node.key) && node.children.length > 0
    const children = open ? placeGroup(node.key, node.children, depth + 1) : []
    let y: number
    if (children.length > 0) {
      y = children[0].y
    } else {
      y = row * ROW_HEIGHT
      row += 1
    }
    const point = { depth, y, key: node.key }
    for (const child of children) {
      links.push({ from: point, to: child })
    }
    nodes.push({ node, depth, y })
    return point
  }

  placeGroup(ROOT_GROUP, roots, 0)

  const depths = Math.max(1, chars.length, ...more.map(({ depth }) => depth + 1))
  const widths = Array.from({ length: depths }, (_, depth) =>
    nodeWidth(chars[depth] ?? 0, metaChars[depth] ?? 0),
  )
  const lefts = widths.map((_, depth) =>
    widths.slice(0, depth).reduce((sum, width) => sum + width + COLUMN_GAP, 0),
  )

  return {
    nodes: nodes.map(({ node, depth, y }) => ({ node, x: lefts[depth], y, width: widths[depth] })),
    more: more.map(({ depth, ...rest }) => ({ ...rest, x: lefts[depth], width: widths[depth] })),
    edges: links.map(({ from, to }) => ({
      from: { x: lefts[from.depth] + widths[from.depth], y: from.y },
      to: { x: lefts[to.depth], y: to.y },
      toKey: to.key ?? '',
    })),
    width: lefts[depths - 1] + widths[depths - 1],
    height: Math.max(1, row) * ROW_HEIGHT,
  }
}

/** Roughly how many nodes fit on screen while a tree still reads at a glance. */
export const AUTO_OPEN_BUDGET = 150

/**
 * Which nodes start open: level by level from the roots, opening each parent whose children
 * still fit within `budget` visible nodes. A small world opens fully, and a big one as far as
 * stays readable. Children past a page don't count, since they're behind Show more.
 */
export function autoExpanded(roots: TreeNode[], budget = AUTO_OPEN_BUDGET) {
  const open = new Set<string>()
  let visible = roots.length
  let level = roots
  while (level.length > 0) {
    const next: TreeNode[] = []
    for (const node of level) {
      const shown = Math.min(node.children.length, PAGE_SIZE)
      if (shown > 0 && visible + shown <= budget) {
        open.add(node.key)
        visible += shown
        next.push(...node.children.slice(0, PAGE_SIZE))
      }
    }
    level = next
  }
  return open
}
