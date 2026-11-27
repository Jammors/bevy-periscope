import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { pickerGroups, type Registry, type SchemaType } from '@/schema/registry'

type ComponentPickerProps = {
  id?: string
  label?: string
  registry: Registry
  value: string
  placeholder?: string
  invalid?: boolean
  className?: string
  onChange: (text: string) => void
  /** A type was chosen from the list. */
  onPick: (type: SchemaType) => void
  /** Enter was pressed with nothing highlighted, or focus left the field. */
  onCommit?: () => void
  /**
   * Changing this focuses the field without opening the list, ready for typing.
   * An open list would cover whatever is below the field.
   */
  focusRequest?: number
}

/** The option highlighted after moving `step` from `active`, wrapping round. -1 is none. */
export function stepHighlight(active: number, step: number, count: number) {
  if (active === -1) {
    return step > 0 ? 0 : count - 1
  }
  return (active + step + count) % Math.max(count, 1)
}

/** Finds a component by name, listing the app's own crates before Bevy's. */
export function ComponentPicker(props: ComponentPickerProps) {
  const { id, label, registry, value, placeholder, invalid, className } = props
  const { onChange, onPick, onCommit, focusRequest } = props
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  // Set while focusing for focusRequest, so that focus doesn't open the list.
  const quietFocus = useRef(false)

  useEffect(() => {
    if (focusRequest) {
      quietFocus.current = true
      input.current?.focus()
      quietFocus.current = false
    }
  }, [focusRequest])

  const { groups, hidden } = useMemo(() => pickerGroups(registry, value), [registry, value])
  const options = useMemo(() => groups.flatMap(({ items }) => items), [groups])

  function close() {
    setOpen(false)
    setActive(-1)
  }

  function pick(type: SchemaType) {
    onPick(type)
    close()
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive(stepHighlight(active, step, options.length))
    } else if (event.key === 'Escape') {
      close()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (open && options[active]) {
        pick(options[active])
      } else {
        onCommit?.()
        close()
      }
    }
  }

  const optionId = (typePath: string) => `${listId}-${typePath.replace(/\W/g, '-')}`

  return (
    <div className={cn('relative min-w-0', className)}>
      <Input
        ref={input}
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={options[active] ? optionId(options[active].typePath) : undefined}
        aria-invalid={invalid}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onFocus={() => setOpen(!quietFocus.current)}
        onBlur={() => {
          close()
          onCommit?.()
        }}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={label ?? 'Components'}
          className="absolute top-full z-30 mt-1 max-h-72 w-full min-w-64 overflow-auto rounded-md border bg-popover p-1 shadow-lg"
        >
          {groups.length === 0 && (
            <p className="p-2 text-[13px] text-text-secondary">No components match.</p>
          )}
          {groups.map(({ crate, items }) => (
            <div key={crate} role="group" aria-label={crate}>
              <p className="px-2 pt-2 pb-1 font-mono text-[11px] text-text-tertiary">{crate}</p>
              {items.map((type) => (
                <button
                  key={type.typePath}
                  id={optionId(type.typePath)}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  title={type.typePath}
                  aria-selected={options[active]?.typePath === type.typePath}
                  className="block w-full truncate rounded-sm px-2 py-1 text-left text-[13px] hover:bg-accent aria-selected:bg-accent"
                  // Keeps focus in the field, so its blur doesn't commit the typed text first.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(type)}
                >
                  {type.shortPath}
                </button>
              ))}
            </div>
          ))}
          {hidden > 0 && (
            <p className="p-2 text-xs text-text-tertiary">{hidden} more. Keep typing to narrow it.</p>
          )}
        </div>
      )}
    </div>
  )
}
