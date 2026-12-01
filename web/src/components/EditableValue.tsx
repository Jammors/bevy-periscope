import { useEffect, useRef } from 'react'
import type { BrpClient } from '@/brp/client'
import type { WriteTarget } from '@/brp/world'
import { Pencil } from 'lucide-react'
import { Hint } from '@/components/Hint'
import { ValueTree } from '@/components/ValueTree'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Registry } from '@/schema/registry'

type EditableValueProps = {
  client: BrpClient
  registry: Registry
  target: WriteTarget
  typePath: string
  value: unknown
  /** Set when the app doesn't offer the method that writes this value. */
  readOnly?: boolean
  onSaved: () => void
  /** Edit mode, turned on and off by an EditButton or e. */
  editing?: boolean
}

type EditButtonProps = { name: string; editing: boolean; onClick: () => void }

/** The pencil beside a value's pin, in its row or panel header, which turns edit mode on and off. */
export function EditButton({ name, editing, onClick }: EditButtonProps) {
  return (
    <Hint text={editing ? 'Stop editing' : `Edit ${name} (e)`}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Edit ${name}`}
        aria-pressed={editing}
        className={cn('shrink-0', editing ? 'text-primary' : 'text-text-tertiary')}
        onClick={onClick}
      >
        <Pencil />
      </Button>
    </Hint>
  )
}

/**
 * A value that a click edits in place, one value at a time. Edit mode, from an EditButton,
 * adds the controls that change the shape of lists, sets and maps.
 */
export function EditableValue(props: EditableValueProps) {
  const { readOnly = false, editing = false, ...tree } = props
  const box = useRef<HTMLDivElement>(null)

  // Starting edit mode focuses the first value, so Enter edits it and ↑ ↓ move on from there.
  useEffect(() => {
    if (editing) {
      box.current?.querySelector<HTMLElement>('[data-value-field], input, textarea, select')?.focus()
    }
  }, [editing])

  return (
    <div ref={box}>
      <ValueTree {...tree} readOnly={readOnly} editing={editing} />
    </div>
  )
}
