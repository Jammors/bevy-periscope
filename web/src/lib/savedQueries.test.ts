import { describe, expect, test } from 'bun:test'
import { EMPTY_QUERY } from '@/query/model'
import { loadSavedQueries, saveQueries } from './savedQueries'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

describe('saved queries', () => {
  const items = [{ name: 'Hurt', query: { ...EMPTY_QUERY, with: ['game::Health'] } }]

  test('come back for the same app only', () => {
    const storage = memoryStorage()
    saveQueries('http://a', items, storage)

    expect(loadSavedQueries('http://a', storage)).toEqual(items)
    expect(loadSavedQueries('http://b', storage)).toEqual([])
  })

  test('drop entries that no longer read as queries', () => {
    const storage = memoryStorage()
    storage.setItem(
      'periscope-queries:http://a',
      JSON.stringify([{ name: 'Hurt', query: '{"with":["game::Health"]}' }, { name: 'Bad', query: '{"with":3}' }, 7]),
    )

    expect(loadSavedQueries('http://a', storage)).toEqual(items)
  })
})
