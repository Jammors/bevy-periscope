import { describe, expect, test } from 'bun:test'
import { isLoopback, linkedUrl, startingApp, withLinkedUrl } from './savedConnection'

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

function storageWith(saved?: string) {
  const items = new Map(saved === undefined ? [] : [['periscope-connection', saved]])
  return { getItem: (key: string) => items.get(key) ?? null } as Storage
}

describe('starting app', () => {
  test('knows which addresses are on this computer', () => {
    expect(isLoopback('http://localhost:15702')).toBe(true)
    expect(isLoopback('http://127.0.0.1:15702')).toBe(true)
    expect(isLoopback('http://127.4.5.6')).toBe(true)
    expect(isLoopback('http://[::1]:15702')).toBe(true)
    expect(isLoopback('http://localhost.example.com')).toBe(false)
    expect(isLoopback('http://127.0.0.1.example.com')).toBe(false)
    expect(isLoopback('http://192.168.1.5:15702')).toBe(false)
    expect(isLoopback('not a url')).toBe(false)
  })

  test('connects to the saved app when nothing is linked', () => {
    expect(startingApp('', storageWith('http://10.0.0.2:15702'))).toEqual({
      connect: 'http://10.0.0.2:15702',
      show: 'http://10.0.0.2:15702',
    })
    expect(startingApp('', storageWith())).toEqual({ connect: undefined, show: undefined })
  })

  test('connects to a linked app on this computer, or the one already saved', () => {
    expect(startingApp('?app=127.0.0.1:15702', storageWith())).toEqual({
      connect: 'http://127.0.0.1:15702',
      show: 'http://127.0.0.1:15702',
    })
    expect(startingApp('?app=http://10.0.0.2:15702', storageWith('http://10.0.0.2:15702')).connect).toBe(
      'http://10.0.0.2:15702',
    )
  })

  test('only shows a linked app on another computer', () => {
    expect(startingApp('?app=http://attacker.example', storageWith('http://127.0.0.1:15702'))).toEqual({
      show: 'http://attacker.example',
    })
  })
})
