import { describe, expect, test } from 'bun:test'
import type { QueryRow } from '@/brp/world'
import type { Registry } from '@/schema/registry'
import { EMPTY_QUERY } from './model'
import { exportFileName, toCsv, toJson } from './export'

const NAME = 'bevy_ecs::name::Name'
const HEALTH = 'game::Health'
const BOSS = 'game::Boss'
const registry = {
  [HEALTH]: { shortPath: 'Health', typePath: HEALTH, kind: 'Struct', properties: { current: { type: { $ref: '#/$defs/f32' } } } },
  [BOSS]: { shortPath: 'Boss', typePath: BOSS, kind: 'Struct' },
} as Registry

// Name is shown on every row already, and Boss is a marker, so only Health is a column.
const query = { ...EMPTY_QUERY, with: [NAME, HEALTH, BOSS] }
const rows: QueryRow[] = [
  { entity: 4294967258, components: { [NAME]: 'Ogre, "big"', [HEALTH]: { current: 5 } } },
  { entity: 4294967257, components: {} },
]

describe('toCsv', () => {
  test('has the columns of the table, quoting where it must', () => {
    expect(toCsv(rows, query, registry)).toBe(
      'Entity,Name,Health\r\n' +
        '37v0,"Ogre, ""big""","{""current"":5}"\r\n' +
        '38v0,,\r\n',
    )
  })

  test('keeps a name a spreadsheet would run as a formula as text, but not a negative number', () => {
    const tricky: QueryRow[] = [{ entity: 4294967258, components: { [NAME]: '=1+1', [HEALTH]: -5 } }]
    expect(toCsv(tricky, { ...EMPTY_QUERY, with: [HEALTH] }, registry)).toBe(
      "Entity,Name,Health\r\n37v0,'=1+1,-5\r\n",
    )
  })

  test('also guards a formula after leading spaces', () => {
    const spaced: QueryRow[] = [{ entity: 4294967258, components: { [NAME]: '  =1+1' } }]
    expect(toCsv(spaced, EMPTY_QUERY, registry)).toBe("Entity,Name\r\n37v0,'  =1+1\r\n")
  })
})

describe('toJson', () => {
  test('keeps full type paths and raw IDs', () => {
    expect(JSON.parse(toJson(rows, query, registry))).toEqual([
      {
        entity: '37v0',
        id: 4294967258,
        name: 'Ogre, "big"',
        components: { [HEALTH]: { current: 5 } },
      },
      { entity: '38v0', id: 4294967257, components: { [HEALTH]: null } },
    ])
  })

  test('leaves out what the query has none of', () => {
    expect(JSON.parse(toJson(rows.slice(1), EMPTY_QUERY, registry))).toEqual([{ entity: '38v0', id: 4294967257 }])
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
