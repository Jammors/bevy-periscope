import { describe, expect, test } from 'bun:test'
import { autoExpanded, buildForest, layoutTree, NODE_WIDTH, PAGE_SIZE, pathTo, ROOT_GROUP, ROW_HEIGHT, summarize } from './tree'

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
    expect(layout.width).toBe(NODE_WIDTH)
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
