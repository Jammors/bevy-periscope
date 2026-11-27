import { useMemo } from 'react'
import { useChangeCount } from '@/lib/useValueChange'
import { cn } from '@/lib/utils'
import { type PreviewPart, type PreviewTone, previewParts, previewText } from '@/schema/preview'
import type { Registry } from '@/schema/registry'
import { buildTree } from '@/schema/tree'

const TONES: Record<PreviewTone, string> = {
  key: 'text-data-key',
  number: 'text-data-number',
  string: 'text-data-string',
  boolean: 'text-data-boolean',
  value: 'text-foreground',
  muted: 'text-text-tertiary',
}

/**
 * Preview parts on one line, coloured like the inspector's tree. They light up when the value
 * changes, and a space too narrow for them ends in an ellipsis.
 */
export function PreviewLine({ parts, className }: { parts: PreviewPart[]; className?: string }) {
  const text = previewText(parts)
  const changes = useChangeCount(text)
  return (
    <span
      // A new key restarts the animation on each change.
      key={changes}
      className={cn('block truncate font-mono text-xs', className, changes > 0 && 'ps-changed')}
    >
      {parts.map(({ text: piece, tone }, i) => (
        <span key={i} className={TONES[tone]}>
          {piece}
        </span>
      ))}
    </span>
  )
}

type ValuePreviewProps = { registry: Registry; typePath: string; value: unknown; className?: string }

/** A component or resource on one line, for a table cell or a collapsed row. */
export function ValuePreview({ registry, typePath, value, className }: ValuePreviewProps) {
  const parts = useMemo(
    () => previewParts(buildTree(registry, typePath, value)),
    [registry, typePath, value],
  )
  return <PreviewLine parts={parts} className={className} />
}
