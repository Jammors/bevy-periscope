import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { blocks, inline } from './Markdown'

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

describe('inline', () => {
  const linked = (text: string, known: string[]) =>
    inline(text, () => {}, new Set(known))
      .filter((part): part is ReactElement<{ label: string }> => typeof part === 'object' && part !== null)
      .map((part) => part.props.label)

  test('links entities seen in the conversation, not prose that looks like one', () => {
    expect(linked('Join a 2v2 match, then check 37v0', ['37v0'])).toEqual(['37v0'])
  })
})
