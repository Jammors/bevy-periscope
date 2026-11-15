import { useEffect, useRef, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import type { WriteTarget } from '@/brp/world'
import { ValueEditor } from '@/components/ValueEditor'
import { Pencil } from 'lucide-react'
import { ValueView } from '@/components/ValueView'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Registry } from '@/schema/registry'

type EditableValueProps = {
  client: BrpClient
  registry: Registry
  target: WriteTarget
  typePath: string
  name: string
  value: unknown
  /** What to show when reading, if that differs from the raw value being edited. */
  display?: unknown
  /** Set when the app doesn't offer the method that writes this value. */
  readOnly?: boolean
  onSaved: () => void
  /** Set with `onEditingChange` to start and stop editing from outside, such as an EditButton or e. */
  editing?: boolean
  onEditingChange?: (editing: boolean) => void
}

type EditButtonProps = { name: string; editing: boolean; onClick: () => void }

/** The pencil beside a value's pin, in its row or panel header, which starts and stops editing. */
export function EditButton({ name, editing, onClick }: EditButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Edit ${name}`}
      aria-pressed={editing}
      title={editing ? 'Stop editing' : `Edit ${name} (e)`}
      className={cn('shrink-0', editing ? 'text-primary' : 'text-text-tertiary')}
      onClick={onClick}
    >
      <Pencil />
    </Button>
  )
}

/**
 * Shows a value, which a click starts editing, alongside an EditButton in its header. Done
 * stops editing, below the editor.
 */
export function EditableValue(props: EditableValueProps) {
  const { name, display, readOnly = false, editing: shown, onEditingChange, ...editor } = props
  const [own, setOwn] = useState(false)
  const editing = shown ?? own
  const setEditing = onEditingChange ?? setOwn
  const box = useRef<HTMLDivElement>(null)

  // Starting an edit puts the cursor in the first field, so typing can begin at once.
  useEffect(() => {
    if (editing) {
      box.current?.querySelector<HTMLElement>('input, textarea, select')?.focus()
    }
  }, [editing])

  if (readOnly) {
    return <ValueView value={display ?? editor.value} />
  }

  if (!editing) {
    return (
      // A click edits, but not one that ends a text selection, so values can still be copied.
      <div
        title={`Click to edit ${name}`}
        className="-m-1.5 cursor-text rounded-md p-1.5 hover:ring-1 hover:ring-border"
        onClick={() => window.getSelection()?.isCollapsed !== false && setEditing(true)}
      >
        <ValueView value={display ?? editor.value} />
      </div>
    )
  }

  return (
    <div ref={box} className="flex flex-col gap-3">
      <ValueEditor {...editor} />
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 text-text-secondary"
          aria-label={`Stop editing ${name}`}
          onClick={() => setEditing(false)}
        >
          Done
        </Button>
      </div>
    </div>
  )
}
