import { describe, expect, test } from 'bun:test'
import { sortByName } from './sortByName'

describe('sortByName', () => {
  const rows = [{ name: 'Unit 10' }, {}, { name: 'barracks' }, { name: 'Unit 2' }, { name: 'Armory' }]
  const names = (sorted: { name?: string }[]) => sorted.map(({ name }) => name)

  test('keeps the given order when unsorted', () => {
    expect(sortByName(rows, 'none')).toBe(rows)
  })

  test('sorts A to Z, ignoring case and reading numbers as numbers', () => {
    expect(names(sortByName(rows, 'asc'))).toEqual(['Armory', 'barracks', 'Unit 2', 'Unit 10', undefined])
  })

  test('sorts Z to A, with unnamed rows still last', () => {
    expect(names(sortByName(rows, 'desc'))).toEqual(['Unit 10', 'Unit 2', 'barracks', 'Armory', undefined])
  })

  test('leaves the input alone', () => {
    sortByName(rows, 'asc')
    expect(names(rows)).toEqual(['Unit 10', undefined, 'barracks', 'Unit 2', 'Armory'])
  })
})
