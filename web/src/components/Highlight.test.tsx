import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { Highlight } from './Highlight'

describe('Highlight', () => {
  test('marks the match on the original text after case-changing Unicode', () => {
    const marked = Highlight({ text: 'İstanbul Gate', search: 'gate' }) as ReactElement<{ children: ReactElement<{ children: string }>[] }>
    expect(marked.props.children[1].props.children).toBe('Gate')
  })

  test('marks a search with case-changing Unicode in it', () => {
    const marked = Highlight({ text: 'İstanbul Gate', search: 'İstanbul' }) as ReactElement<{ children: ReactElement<{ children: string }>[] }>
    expect(marked.props.children[1].props.children).toBe('İstanbul')
  })
})
