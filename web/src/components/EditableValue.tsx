import { useEffect, useRef, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import type { WriteTarget } from '@/brp/world'
import { ValueEditor } from '@/components/ValueEditor'
import { ValueView } from '@/components/ValueView'
import { Button } from '@/components/ui/button'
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
  /** Set with `onEditingChange` to start and stop editing from outside, such as with e. */
  editing?: boolean
  onEditingChange?: (editing: boolean) => void
}

/** Shows a value, with a button to edit it. */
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

  return (
    <div ref={box} className="flex flex-col gap-3">
      {editing ? <ValueEditor {...editor} /> : <ValueView value={display ?? editor.value} />}
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 text-text-secondary"
          aria-label={`${editing ? 'Stop editing' : 'Edit'} ${name}`}
          onClick={() => setEditing(!editing)}
        >
          {editing ? 'Done' : 'Edit'}
        </Button>
      </div>
    </div>
  )
}
