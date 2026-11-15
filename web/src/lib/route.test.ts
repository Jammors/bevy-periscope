import { describe, expect, test } from 'bun:test'
import { formatHash, parseHash } from './route'

describe('route hashes', () => {
  test('read back what they write', () => {
    const params = { entity: '37v0', q: '{"with":["game::Health"]}' }
    expect(parseHash(formatHash('query', params))).toEqual({ tab: 'query', params })
    expect(formatHash('visualize')).toBe('#/visualize')
  })

  test('open Home for anything unknown', () => {
    expect(parseHash('')).toEqual({ tab: 'home', params: {} })
    expect(parseHash('#/nowhere?entity=1v0')).toEqual({ tab: 'home', params: { entity: '1v0' } })
  })

  test('take a hash without its slash', () => {
    expect(parseHash('#resources?resource=game::Clock')).toEqual({
      tab: 'resources',
      params: { resource: 'game::Clock' },
    })
  })

  test('open old Map links where their views went', () => {
    expect(parseHash('#/map?mode=spatial')).toEqual({ tab: 'visualize', params: { mode: 'spatial' } })
    expect(parseHash('#/map')).toEqual({ tab: 'visualize', params: {} })
    expect(parseHash('#/map?mode=dataflow')).toEqual({ tab: 'systems', params: {} })
  })
})
