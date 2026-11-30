import type { Select as SelectPrimitive } from '@base-ui/react/select'
import type { FocusEventHandler, ReactNode } from 'react'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export type DropdownOption = {
  value: string
  label: ReactNode
  /** Options with the same group show together under its name. */
  group?: string
  disabled?: boolean
  /** More about the option, shown on hover. */
  title?: string
}

type DropdownProps = {
  value: string | undefined
  onValueChange: (value: string) => void
  options: DropdownOption[]
  /** Shown while nothing is chosen. */
  placeholder?: ReactNode
  id?: string
  'aria-label'?: string
  size?: 'sm' | 'default'
  className?: string
  disabled?: boolean
  onFocus?: FocusEventHandler<HTMLButtonElement>
  /** Opens the list as soon as it shows, for a dropdown that appears because of a click. */
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, details: SelectPrimitive.Root.ChangeEventDetails) => void
}

/** Picks one of a short list, drawn in the app's style rather than the browser's. */
export function Dropdown(props: DropdownProps) {
  const { value, onValueChange, options, placeholder, size, className, disabled } = props
  const groups = [...new Set(options.map(({ group }) => group ?? ''))]
  const item = (option: DropdownOption) => (
    <SelectItem key={option.value} value={option.value} disabled={option.disabled} title={option.title}>
      {option.label}
    </SelectItem>
  )

  return (
    <Select
      value={value === undefined || value === '' ? null : value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next)
      }}
      items={options.map(({ value, label }) => ({ value, label }))}
      disabled={disabled}
      defaultOpen={props.defaultOpen}
      onOpenChange={props.onOpenChange}
    >
      <SelectTrigger
        id={props.id}
        aria-label={props['aria-label']}
        size={size}
        className={className}
        onFocus={props.onFocus}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {groups.map((group) =>
          group ? (
            <SelectGroup key={group}>
              <SelectLabel>{group}</SelectLabel>
              {options.filter((option) => option.group === group).map(item)}
            </SelectGroup>
          ) : (
            options.filter((option) => !option.group).map(item)
          ),
        )}
      </SelectContent>
    </Select>
  )
}
