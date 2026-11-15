import { Search, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type SearchBarProps = {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  onEnter?: () => void
  /** Called on ↓, to move from the bar into the results. */
  onDown?: () => void
  /** Whether `/` focuses this bar. Only one visible bar should take it. */
  shortcut?: boolean
  /** A smaller bar, for narrow panels and map overlays. */
  compact?: boolean
  className?: string
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

/** Periscope's search field: tinted so it's easy to spot, and glowing while in use. */
export function SearchBar(props: SearchBarProps) {
  const { label, placeholder, value, onChange, onEnter, onDown, shortcut, compact, className } = props
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!shortcut) {
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
        event.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [shortcut])

  return (
    <div className={cn('relative w-full', className)}>
      <Search
        aria-hidden
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 text-primary',
          compact ? 'left-3 size-4' : 'left-4 size-5',
        )}
      />
      <Input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            onEnter?.()
          } else if (event.key === 'ArrowDown' && onDown) {
            event.preventDefault()
            onDown()
          } else if (event.key === 'Escape') {
            if (value) {
              onChange('')
            } else {
              event.currentTarget.blur()
            }
          }
        }}
        className={cn(
          'border-primary/40 bg-accent-subtle placeholder:text-text-secondary focus-visible:border-primary focus-visible:ring-primary/25 dark:bg-accent-subtle [&::-webkit-search-cancel-button]:appearance-none',
          compact
            ? 'h-10 rounded-lg pr-11 pl-9 text-sm shadow-[0_0_0_3px_var(--ps-accent-subtle)] focus-visible:shadow-[0_0_20px_-6px_var(--primary)] focus-visible:ring-3 md:text-sm'
            : 'h-12 rounded-xl pr-14 pl-12 text-[17px] shadow-[0_0_0_4px_var(--ps-accent-subtle)] focus-visible:shadow-[0_0_28px_-6px_var(--primary)] focus-visible:ring-4 md:text-[17px]',
        )}
      />
      <div className={cn('absolute top-1/2 -translate-y-1/2', compact ? 'right-2' : 'right-3')}>
        {value ? (
          <Button variant="ghost" size="icon-sm" aria-label="Clear search" onClick={() => onChange('')}>
            <X />
          </Button>
        ) : (
          shortcut && (
            <kbd
              aria-hidden
              className="rounded-md border border-border-strong px-2 py-0.5 font-mono text-xs text-text-tertiary"
            >
              /
            </kbd>
          )
        )}
      </div>
    </div>
  )
}
