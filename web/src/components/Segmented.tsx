import type { ReactNode } from 'react'
import { Hint } from '@/components/Hint'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'

type SegmentedProps<T extends string> = {
  label: string
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
  /** `xs` for a control in a toolbar, `sm` for one that heads a view. */
  size?: 'xs' | 'sm'
  className?: string
}

/**
 * One choice from a few, such as Yours or Bevy on Entities, on shadcn's ToggleGroup. One
 * option is always on: pressing the one that's on leaves it on.
 */
export function Segmented<T extends string>(props: SegmentedProps<T>) {
  const { label, value, options, onChange, size = 'xs', className } = props
  return (
    <ToggleGroup
      aria-label={label}
      size="sm"
      spacing={0.5}
      value={[value]}
      onValueChange={(next) => {
        // Empty when the option that's on is pressed again.
        const picked = options.find((option) => option.value === next[0])
        if (picked) onChange(picked.value)
      }}
      className={cn('rounded-md border p-0.5', className)}
    >
      {options.map((option) => {
        const item = (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            // Selected like the active tab, so it stands apart from a hover.
            className={cn(
              'text-text-secondary aria-pressed:bg-accent aria-pressed:text-foreground',
              size === 'xs' && 'h-6 min-w-6 px-2 text-xs',
            )}
          >
            {option.label}
          </ToggleGroupItem>
        )
        return option.title ? (
          <Hint key={option.value} text={option.title}>
            {item}
          </Hint>
        ) : (
          item
        )
      })}
    </ToggleGroup>
  )
}
