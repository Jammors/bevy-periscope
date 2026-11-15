import { describe, expect, test } from 'bun:test'
import { linkedUrl, withLinkedUrl } from './savedConnection'

describe('linked apps', () => {
  test('read back what they write, readably', () => {
    const search = withLinkedUrl('', 'http://127.0.0.1:15702')
    expect(search).toBe('?app=http://127.0.0.1:15702')
    expect(linkedUrl(search)).toBe('http://127.0.0.1:15702')
  })

  test('take a bare host and port', () => {
    expect(linkedUrl('?app=localhost:15702')).toBe('http://localhost:15702')
    expect(linkedUrl('?app=')).toBeUndefined()
    expect(linkedUrl('')).toBeUndefined()
  })

  test('keep other parameters, and can be taken out', () => {
    expect(withLinkedUrl('?app=http://a:1&debug=1', 'http://b:2')).toBe('?app=http://b:2&debug=1')
    expect(withLinkedUrl('?app=http://a:1&debug=1', undefined)).toBe('?debug=1')
    expect(withLinkedUrl('?app=http://a:1', undefined)).toBe('')
  })
})
