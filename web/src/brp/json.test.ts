import { describe, expect, test } from 'bun:test'
import { parseJson, stringifyJson } from './json'

describe('parseJson', () => {
  test('keeps large integers exact', () => {
    expect(parseJson('{"entity":18446744073709551615}')).toEqual({
      entity: 18446744073709551615n,
    })
  })

  test('keeps a bare large integer exact', () => {
    expect(parseJson('18446744073709551615')).toBe(18446744073709551615n)
  })

  test('leaves safe integers as numbers', () => {
    expect(parseJson('{"entity":4294967258}')).toEqual({ entity: 4294967258 })
  })

  test('leaves long floats as numbers beside a large integer', () => {
    expect(parseJson('[9007199254740993,-0.11217660456895828,1e300]')).toEqual([
      9007199254740993n,
      -0.11217660456895828,
      1e300,
    ])
  })

  test('does not change strings that look like integers', () => {
    expect(parseJson('{"a":"1, 9007199254740993,"}')).toEqual({ a: '1, 9007199254740993,' })
  })
})

describe('stringifyJson', () => {
  test('writes bigints as bare numbers', () => {
    expect(stringifyJson({ entity: 18446744073709551615n })).toBe(
      '{"entity":18446744073709551615}',
    )
  })
})
