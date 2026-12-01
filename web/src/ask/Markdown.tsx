import type { ReactNode } from 'react'
import { Hint } from '@/components/Hint'

/** An entity written as Bevy prints it, like 37v0, which becomes a button that opens it. */
const ENTITY = /^\d+v\d+$/

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\b\d+v\d+\b)/g

/**
 * `known` is the entities the conversation has mentioned. Only those are linked in prose, as
 * the model can't name others without guessing, and prose like "a 2v2 match" looks the same.
 */
type MarkdownProps = { text: string; known: ReadonlySet<string>; onEntity: (label: string) => void }

/** Every entity written in `texts`, for `known`. */
export function entitiesIn(texts: string[]) {
  return new Set(texts.flatMap((text) => text.match(/\b\d+v\d+\b/g) ?? []))
}

export function inline(text: string, onEntity: (label: string) => void, known: ReadonlySet<string>): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1) {
      const code = part.slice(1, -1)
      // An entity in code is still an entity, as models often write them that way.
      return ENTITY.test(code) ? (
        <EntityButton key={i} label={code} onEntity={onEntity} />
      ) : (
        <code key={i} className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {code}
        </code>
      )
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>
    }
    if (ENTITY.test(part) && known.has(part)) {
      return <EntityButton key={i} label={part} onEntity={onEntity} />
    }
    return part
  })
}

function EntityButton({ label, onEntity }: { label: string; onEntity: (label: string) => void }) {
  return (
    <Hint text={`Open ${label} in the inspector`}>
      <button
        type="button"
        className="rounded-sm bg-accent-subtle px-1 font-mono text-[0.85em] text-accent-text hover:underline"
        onClick={() => onEntity(label)}
      >
        {label}
      </button>
    </Hint>
  )
}

type Block = { kind: 'paragraph' | 'list' | 'ordered' | 'code'; lines: string[] }

/** Splits text into paragraphs, lists and code blocks, which is all a short answer needs. */
export function blocks(text: string): Block[] {
  const result: Block[] = []
  let current: Block | undefined
  let fenced = false
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('```')) {
      if (fenced) {
        fenced = false
        current = undefined
      } else {
        fenced = true
        current = { kind: 'code', lines: [] }
        result.push(current)
      }
      continue
    }
    if (fenced) {
      current!.lines.push(line)
      continue
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const kind = bullet ? 'list' : numbered ? 'ordered' : line.trim() === '' ? undefined : 'paragraph'
    if (!kind) {
      current = undefined
      continue
    }
    const content = (bullet ?? numbered)?.[1] ?? line.trim()
    if (current?.kind === kind) {
      // A paragraph runs on across lines. A list gets an item per line.
      if (kind === 'paragraph') {
        current.lines[current.lines.length - 1] += ` ${content}`
      } else {
        current.lines.push(content)
      }
    } else {
      current = { kind, lines: [content] }
      result.push(current)
    }
  }
  return result
}

/** A model's answer, with entities as buttons. Not full Markdown, only what answers use. */
export function Markdown({ text, known, onEntity }: MarkdownProps) {
  return (
    <div className="flex flex-col gap-2 text-sm/6">
      {blocks(text).map((block, i) => {
        if (block.kind === 'code') {
          return (
            <pre key={i} className="overflow-x-auto rounded-md bg-muted p-2.5 font-mono text-xs">
              {block.lines.join('\n')}
            </pre>
          )
        }
        if (block.kind === 'paragraph') {
          return <p key={i}>{inline(block.lines[0], onEntity, known)}</p>
        }
        const List = block.kind === 'list' ? 'ul' : 'ol'
        return (
          <List key={i} className={`flex flex-col gap-1 pl-5 ${block.kind === 'list' ? 'list-disc' : 'list-decimal'}`}>
            {block.lines.map((line, j) => (
              <li key={j}>{inline(line, onEntity, known)}</li>
            ))}
          </List>
        )
      })}
    </div>
  )
}
