import { describe, expect, test } from 'bun:test'
import { loadWatched, saveWatched, type WatchItem } from './watchList'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

describe('saved pins', () => {
  const items: WatchItem[] = [
    { kind: 'component', entity: 4294967301, component: 'game::Health', label: 'Player · Health' },
    { kind: 'component', entity: 18446744069414584321n, component: 'game::Health', label: 'Big · Health' },
    { kind: 'resource', resource: 'game::GameClock', label: 'GameClock' },
    { kind: 'entity', entity: 4294967302, label: 'Mess Hall' },
  ]

  test('come back for the same app, keeping large entity IDs exact', () => {
    const storage = memoryStorage()
    saveWatched('http://localhost:15702', items, storage)

    expect(loadWatched('http://localhost:15702', storage)).toEqual(items)
  })

  test('belong to one app', () => {
    const storage = memoryStorage()
    saveWatched('http://localhost:15702', items, storage)

    expect(loadWatched('http://localhost:15703', storage)).toEqual([])
  })

  test('skip anything that is not a pin', () => {
    const storage = memoryStorage()
    storage.setItem('periscope-watch:app', '[{"kind":"resource"},{"kind":"resource","resource":"R","label":"R"},3]')

    expect(loadWatched('app', storage)).toEqual([{ kind: 'resource', resource: 'R', label: 'R' }])
  })

  test('start empty when nothing was saved, or it is not JSON', () => {
    const storage = memoryStorage()
    expect(loadWatched('app', storage)).toEqual([])
    storage.setItem('periscope-watch:app', 'not json')
    expect(loadWatched('app', storage)).toEqual([])
  })
})
