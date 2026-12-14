import { describe, expect, test } from 'bun:test'
import type { QueryRow } from '@/brp/world'
import type { Registry } from '@/schema/registry'
import { EMPTY_QUERY } from './model'
import { exportFileName, toCsv, toJson } from './export'

const NAME = 'bevy_ecs::name::Name'
const HEALTH = 'game::Health'
const BOSS = 'game::Boss'
const registry = {
  [HEALTH]: { shortPath: 'Health', typePath: HEALTH, kind: 'Struct' },
  [BOSS]: { shortPath: 'Boss', typePath: BOSS, kind: 'Struct' },
} as Registry

const query = { ...EMPTY_QUERY, columns: [NAME, HEALTH], has: [BOSS] }
const rows: QueryRow[] = [
  { entity: 4294967258, components: { [NAME]: 'Ogre, "big"', [HEALTH]: { current: 5 } }, has: { [BOSS]: true } },
  { entity: 4294967257, components: {}, has: {} },
]

describe('toCsv', () => {
  test('has the columns of the table, quoting where it must', () => {
    expect(toCsv(rows, query, registry)).toBe(
      'Entity,Name,Health,Has Boss\r\n' +
        '37v0,"Ogre, ""big""","{""current"":5}",Yes\r\n' +
        '38v0,,,No\r\n',
    )
  })

  test('keeps a name a spreadsheet would run as a formula as text, but not a negative number', () => {
    const tricky: QueryRow[] = [{ entity: 4294967258, components: { [NAME]: '=1+1', [HEALTH]: -5 }, has: {} }]
    expect(toCsv(tricky, { ...EMPTY_QUERY, columns: [NAME, HEALTH] }, registry)).toBe(
      "Entity,Name,Health\r\n37v0,'=1+1,-5\r\n",
    )
  })

  test('also guards a formula after leading spaces', () => {
    const spaced: QueryRow[] = [{ entity: 4294967258, components: { [NAME]: '  =1+1' }, has: {} }]
    expect(toCsv(spaced, { ...EMPTY_QUERY, columns: [NAME] }, registry)).toBe("Entity,Name\r\n37v0,'  =1+1\r\n")
  })
})

describe('toJson', () => {
  test('keeps full type paths and raw IDs', () => {
    expect(JSON.parse(toJson(rows, query))).toEqual([
      {
        entity: '37v0',
        id: 4294967258,
        name: 'Ogre, "big"',
        components: { [HEALTH]: { current: 5 } },
        has: { [BOSS]: true },
      },
      { entity: '38v0', id: 4294967257, components: { [HEALTH]: null }, has: { [BOSS]: false } },
    ])
  })

  test('leaves out what the query has none of', () => {
    expect(JSON.parse(toJson(rows.slice(1), EMPTY_QUERY))).toEqual([{ entity: '38v0', id: 4294967257 }])
  })
})

describe('exportFileName', () => {
  test("uses the saved query's name and the time", () => {
    const now = new Date(2026, 10, 15, 9, 5, 3)
    expect(exportFileName('Low health!', 'csv', now)).toBe('periscope-low-health-2026-11-15-090503.csv')
    expect(exportFileName(undefined, 'json', now)).toBe('periscope-query-2026-11-15-090503.json')
    expect(exportFileName('!!!', 'json', now)).toBe('periscope-query-2026-11-15-090503.json')
  })
})
