import { Autocomplete } from '@base-ui/react/autocomplete'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { Input } from '@/components/ui/input'

export type Suggestion = {
  /** What picking it puts in the field. */
  value: string
  /** Shown beside it, more quietly. */
  detail?: ReactNode
}

type SuggestProps = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'defaultValue'> & {
  value: string
  onValueChange: (value: string) => void
  suggestions: (string | Suggestion)[]
  /** How many matches to list, so a long list stays quick. */
  limit?: number
}

/**
 * A text field that suggests what to type, in the app's style rather than the browser's.
 * Anything can still be typed: the list only helps, and Enter with nothing highlighted keeps
 * what was typed.
 *
 * Built on Base UI's Autocomplete directly, since shadcn has no autocomplete, and its
 * Combobox only accepts a value from the list. Entity names, IDs and field paths need free text.
 */
export function Suggest({ value, onValueChange, suggestions, limit = 50, ...inputProps }: SuggestProps) {
  const items = suggestions.map((item) => (typeof item === 'string' ? { value: item } : item))
  const typed = value.trim().toLowerCase()
  const matches = items.filter((item) => item.value.toLowerCase().includes(typed)).slice(0, limit)
  const [open, setOpen] = useState(false)
  // Closed for good while nothing matches, so suggestions that arrive later, such as
  // entities still loading, don't pop up after the field has been left.
  if (open && matches.length === 0) setOpen(false)

  return (
    <Autocomplete.Root
      items={items}
      filteredItems={matches}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      itemToStringValue={(item: Suggestion) => item.value}
      // Open only with something to show. An empty list still counts as open, and an open
      // list hides the rest of the page from screen readers.
      open={open && matches.length > 0}
      onOpenChange={setOpen}
    >
      <Autocomplete.Input render={<Input />} {...inputProps} />
      <Autocomplete.Portal>
        <Autocomplete.Positioner sideOffset={4} align="start" className="isolate z-50">
          <Autocomplete.Popup className="max-h-[min(20rem,var(--available-height))] w-max max-w-[min(32rem,var(--available-width))] min-w-(--anchor-width) overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10">
            <Autocomplete.List>
              {(item: Suggestion) => (
                <Autocomplete.Item
                  key={item.value}
                  value={item}
                  className="flex cursor-default items-baseline gap-3 rounded-md px-1.5 py-1 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  <span className="shrink-0">{item.value}</span>
                  {item.detail && <span className="ml-auto min-w-0 truncate text-xs text-text-tertiary">{item.detail}</span>}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  )
}
