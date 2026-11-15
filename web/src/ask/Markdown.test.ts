import { describe, expect, test } from 'bun:test'
import { blocks } from './Markdown'

describe('blocks', () => {
  test('splits paragraphs, lists and code, joining wrapped lines', () => {
    expect(blocks('Two units\nare hurt:\n\n- 37v0\n- 38v0\n1. first\n```\nx = 1\n```\nDone.')).toEqual([
      { kind: 'paragraph', lines: ['Two units are hurt:'] },
      { kind: 'list', lines: ['37v0', '38v0'] },
      { kind: 'ordered', lines: ['first'] },
      { kind: 'code', lines: ['x = 1'] },
      { kind: 'paragraph', lines: ['Done.'] },
    ])
  })
})
