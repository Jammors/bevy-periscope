import { describe, expect, test } from 'bun:test'
import { describeEntity, entityOption, resolveEntity } from './entityPick'

// 4294967259 is how Bevy stores 36v0, and 4294967258 is 37v0.
const entities = [
  { id: 4294967259, name: 'Unit 3' },
  { id: 4294967258, name: 'Mess Hall' },
  { id: 4294967257 },
]

describe('entityOption', () => {
  test('reads as the name, then the ID Bevy prints', () => {
    expect(entityOption(entities[0])).toBe('Unit 3 · 36v0')
    expect(entityOption(entities[2])).toBe('Unnamed · 38v0')
  })
})

describe('resolveEntity', () => {
  test('takes a suggestion, or an ID however it is written', () => {
    expect(resolveEntity(entities, 'Unit 3 · 36v0')).toBe(4294967259)
    expect(resolveEntity(entities, ' 37v0 ')).toBe(4294967258)
    expect(resolveEntity(entities, '4294967257')).toBe(4294967257)
  })

  test('takes a name only one entity has, in any case', () => {
    expect(resolveEntity(entities, 'mess hall')).toBe(4294967258)
    expect(resolveEntity([...entities, { id: 1, name: 'Mess Hall' }], 'Mess Hall')).toBeUndefined()
  })

  test('finds nothing for an unknown name or empty text', () => {
    expect(resolveEntity(entities, 'Nobody')).toBeUndefined()
    expect(resolveEntity(entities, '  ')).toBeUndefined()
  })
})

describe('describeEntity', () => {
  test('shows a known entity by name, and an unknown one by ID', () => {
    expect(describeEntity(entities, 4294967259)).toBe('Unit 3 · 36v0')
    expect(describeEntity(entities, 4294967250)).toBe('45v0')
    expect(describeEntity(entities, null)).toBe('')
  })
})
