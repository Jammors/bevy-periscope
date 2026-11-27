import { describe, expect, test } from 'bun:test'
import {
  autoExpanded,
  buildForest,
  COLUMN_GAP,
  displayName,
  layoutTree,
  MAX_NAME_CHARS,
  metaText,
  middleTruncate,
  MIN_NODE_WIDTH,
  nodeWidth,
  PAGE_SIZE,
  pathTo,
  ROOT_GROUP,
  ROW_HEIGHT,
  summarize,
} from './tree'

const rows = [
  { id: 1, name: 'Root' },
  { id: 2, name: 'Unit 10', parent: 1 },
  { id: 3, name: 'Unit 2', parent: 1 },
  { id: 4, name: 'Leaf', parent: 2 },
]

describe('buildForest', () => {
  test('links children and sorts names with numbers in order', () => {
    const { roots } = buildForest(rows)

    expect(roots.map((node) => node.name)).toEqual(['Root'])
    expect(roots[0].children.map((node) => node.name)).toEqual(['Unit 2', 'Unit 10'])
  })

  test('treats a child of an unlisted parent as a root', () => {
    expect(buildForest([{ id: 5, parent: 99 }]).roots.map((node) => node.key)).toEqual(['5'])
  })

  test('keeps large entity IDs distinct', () => {
    const { nodes } = buildForest([{ id: 2n ** 60n }, { id: 2n ** 60n + 1n, parent: 2n ** 60n }])

    expect(nodes.get(String(2n ** 60n))?.children).toHaveLength(1)
  })

  test('leaves a cycle out of the roots instead of looping', () => {
    const { roots } = buildForest([
      { id: 1, parent: 2 },
      { id: 2, parent: 1 },
    ])

    expect(roots).toEqual([])
    expect(summarize(roots).entities).toBe(0)
  })
})

describe('summarize', () => {
  test('counts entities, roots, depth and the widest parent', () => {
    expect(summarize(buildForest(rows).roots)).toEqual({
      entities: 4,
      roots: 1,
      deepest: 3,
      widest: 2,
    })
  })
})

describe('pathTo', () => {
  test('walks up to the root', () => {
    const { nodes } = buildForest(rows)

    expect([...pathTo(nodes, '4')]).toEqual(['4', '2', '1'])
    expect(pathTo(nodes, undefined).size).toBe(0)
  })
})

describe('layoutTree', () => {
  const { roots } = buildForest(rows)
  const none = new Map<string, number>()

  test('shows only roots when nothing is expanded', () => {
    const layout = layoutTree(roots, new Set(), none)

    expect(layout.nodes.map(({ node }) => node.key)).toEqual(['1'])
    expect(layout.edges).toHaveLength(0)
    expect(layout.width).toBe(nodeWidth('Root'.length, metaText(roots[0]).length))
  })

  test('lines a parent up with its first child, with no nodes overlapping', () => {
    const layout = layoutTree(roots, new Set(['1', '2']), none)
    const position = (key: string) => layout.nodes.find(({ node }) => node.key === key)!
    const cells = layout.nodes.map(({ x, y }) => `${x}:${y}`)

    expect(position('1').y).toBe(position('3').y)
    expect(position('4').x).toBeGreaterThan(position('2').x)
    expect(layout.edges).toHaveLength(3)
    expect(new Set(cells).size).toBe(cells.length)
  })

  test('sizes each column to the longest name shown in it', () => {
    const long = 'Workshop and Vehicle Maintenance Bay Two'
    const named = [
      { id: 1, name: 'Base' },
      { id: 2, name: long, parent: 1 },
      { id: 3, name: 'Armory', parent: 1 },
    ]
    const forest = buildForest(named)
    const layout = layoutTree(forest.roots, new Set(['1']), none)
    const position = (key: string) => layout.nodes.find(({ node }) => node.key === key)!
    const meta = (key: string) => metaText(forest.nodes.get(key)!).length

    expect(position('1').width).toBe(nodeWidth('Base'.length, meta('1')))
    expect(position('2').width).toBe(nodeWidth(long.length, meta('2')))
    expect(position('2').width).toBeGreaterThan(position('1').width)
    expect(position('3').width).toBe(position('2').width)
    expect(position('2').x).toBe(position('1').width + COLUMN_GAP)
    expect(layout.width).toBe(position('2').x + position('2').width)
  })

  test('draws lines from the right edge of a parent to the left of its child', () => {
    const layout = layoutTree(roots, new Set(['1']), none)
    const root = layout.nodes.find(({ node }) => node.key === '1')!
    const [edge] = layout.edges

    expect(edge.from.x).toBe(root.x + root.width)
    expect(edge.to.x).toBe(root.x + root.width + COLUMN_GAP)
  })

  test('caps children per parent, with a marker for the rest', () => {
    const wide = [
      { id: 1 },
      ...Array.from({ length: PAGE_SIZE + 3 }, (_, i) => ({ id: i + 2, parent: 1 })),
    ]
    const layout = layoutTree(buildForest(wide).roots, new Set(['1']), none)

    expect(layout.nodes).toHaveLength(PAGE_SIZE + 1)
    expect(layout.more).toMatchObject([{ parentKey: '1', hidden: 3 }])
    expect(layout.height).toBe((PAGE_SIZE + 1) * ROW_HEIGHT)
  })

  test('shows more when a group limit grows', () => {
    const wide = [
      { id: 1 },
      ...Array.from({ length: PAGE_SIZE + 3 }, (_, i) => ({ id: i + 2, parent: 1 })),
    ]
    const shown = new Map([['1', PAGE_SIZE + 3]])

    expect(layoutTree(buildForest(wide).roots, new Set(['1']), shown).more).toHaveLength(0)
  })

  test('caps roots too', () => {
    const many = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({ id: i + 1 }))
    const layout = layoutTree(buildForest(many).roots, new Set(), none)

    expect(layout.more).toMatchObject([{ parentKey: ROOT_GROUP, hidden: 1 }])
  })
})

describe('autoExpanded', () => {
  test('opens a small tree all the way down', () => {
    const { roots } = buildForest(rows)
    expect(autoExpanded(roots)).toEqual(new Set(['1', '2']))
  })

  test('opens level by level, stopping before the budget', () => {
    // Two roots, each with 3 children, each of those with 3 more.
    const wide = [1, 2].flatMap((root) => [
      { id: root * 100 },
      ...[1, 2, 3].flatMap((child) => [
        { id: root * 100 + child, parent: root * 100 },
        ...[1, 2, 3].map((leaf) => ({ id: root * 100 + child * 10 + leaf, parent: root * 100 + child })),
      ]),
    ])
    const { roots } = buildForest(wide)

    // 2 roots + 6 children fit in 10, but no grandchildren.
    expect(autoExpanded(roots, 10)).toEqual(new Set(['100', '200']))
    // In 20, the first four children open too, before the budget runs out.
    expect(autoExpanded(roots, 20).size).toBe(6)
  })

  test("counts only a page of a big parent's children", () => {
    const big = [{ id: 1 }, ...Array.from({ length: PAGE_SIZE + 30 }, (_, i) => ({ id: i + 2, parent: 1 }))]
    expect(autoExpanded(buildForest(big).roots, PAGE_SIZE + 1)).toEqual(new Set(['1']))
  })
})

describe('names', () => {
  test('sizes a node for its name or the line under it, whichever is longer', () => {
    expect(nodeWidth(0)).toBe(MIN_NODE_WIDTH)
    expect(nodeWidth(40)).toBeGreaterThan(nodeWidth(20))
    expect(nodeWidth(0, 40)).toBeGreaterThan(MIN_NODE_WIDTH)
  })

  test('cuts a long name in the middle, keeping more of the start', () => {
    const name = 'Workshop and Vehicle Maintenance Bay Number Twelve'
    const cut = middleTruncate(name, MAX_NAME_CHARS)

    expect([...cut]).toHaveLength(MAX_NAME_CHARS)
    expect(cut.startsWith('Workshop and Vehicle')).toBe(true)
    expect(cut.endsWith('Number Twelve')).toBe(true)
    expect(cut).toContain('…')
  })

  test('leaves a name within the limit alone', () => {
    expect(middleTruncate('Dungeon Level 12', MAX_NAME_CHARS)).toBe('Dungeon Level 12')
    expect(middleTruncate('x'.repeat(MAX_NAME_CHARS), MAX_NAME_CHARS)).toHaveLength(MAX_NAME_CHARS)
  })

  test('shows Unnamed for an entity without a name', () => {
    expect(displayName({ key: '1', id: 1, children: [] })).toBe('Unnamed')
  })
})
