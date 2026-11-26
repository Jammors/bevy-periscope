import type { EntityId, HierarchyRow } from '@/brp/world'

export const PAGE_SIZE = 50
export const ROW_HEIGHT = 44
export const COLUMN_WIDTH = 232
export const NODE_WIDTH = 184
export const NODE_HEIGHT = 36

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

export type PlacedNode = { node: TreeNode; x: number; y: number }
export type PlacedMore = { parentKey: string; hidden: number; x: number; y: number }
type Point = { x: number; y: number; key?: string }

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
 * lines up with its first child, which keeps roots in view on long branches.
 */
export function layoutTree(
  roots: TreeNode[],
  expanded: Set<string>,
  shown: Map<string, number>,
): TreeLayout {
  const layout: TreeLayout = { nodes: [], more: [], edges: [], width: 0, height: 0 }
  let row = 0

  function placeGroup(group: string, items: TreeNode[], depth: number) {
    const limit = shown.get(group) ?? PAGE_SIZE
    const visible: Point[] = items.slice(0, limit).map((node) => place(node, depth))
    const x = depth * COLUMN_WIDTH
    if (items.length > limit) {
      const y = row * ROW_HEIGHT
      layout.more.push({ parentKey: group, hidden: items.length - limit, x, y })
      visible.push({ x, y })
      row += 1
    }
    return visible
  }

  function place(node: TreeNode, depth: number) {
    const x = depth * COLUMN_WIDTH
    const open = expanded.has(node.key) && node.children.length > 0
    const children = open ? placeGroup(node.key, node.children, depth + 1) : []
    let y: number
    if (children.length > 0) {
      y = children[0].y
    } else {
      y = row * ROW_HEIGHT
      row += 1
    }
    for (const child of children) {
      layout.edges.push({ from: { x, y }, to: child, toKey: child.key ?? '' })
    }
    layout.nodes.push({ node, x, y })
    return { x, y, key: node.key }
  }

  placeGroup(ROOT_GROUP, roots, 0)

  let right = 0
  for (const { x } of [...layout.nodes, ...layout.more]) {
    right = Math.max(right, x)
  }
  layout.width = right + NODE_WIDTH
  layout.height = Math.max(1, row) * ROW_HEIGHT
  return layout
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
