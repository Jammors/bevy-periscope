import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A spinning circle. It only appears once a load has run for a moment, so a fast one
 * doesn't flash it.
 */
export function Spinner({ className }: { className?: string }) {
  return (
    <LoaderCircle
      aria-hidden
      className={cn('ps-delayed size-3.5 shrink-0 animate-spin text-text-tertiary', className)}
    />
  )
}

/** A view's status line while it loads, in place of its counts. */
export function LoadingText({ children = 'Loading…' }: { children?: ReactNode }) {
  return (
    <span role="status" className="inline-flex items-center gap-1.5">
      <Spinner />
      {children}
    </span>
  )
}

type LoadingPanelProps = { label?: string; className?: string }

/** Fills a view's body during its first load, sized by `className` like the content it stands for. */
export function LoadingPanel({ label = 'Loading…', className }: LoadingPanelProps) {
  return (
    <div
      role="status"
      className={cn('flex flex-col items-center justify-center gap-3 p-6 text-center', className)}
    >
      <Spinner className="size-6" />
      <p className="ps-delayed text-sm text-text-secondary">{label}</p>
    </div>
  )
}
