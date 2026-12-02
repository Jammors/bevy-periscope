import type { CSSProperties, ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export type Stat = { label: string; value: ReactNode; note?: string; alert?: boolean }

function StatCell({ label, value, note, alert }: Stat) {
  return (
    <div className="flex-[1_1_200px] border-r px-6 py-5 last:border-r-0">
      <div className="text-[13px] text-text-secondary">{label}</div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-[34px]/10 font-semibold tracking-tight tabular-nums">{value}</span>
        {note && (
          <span className={cn('font-mono text-xs', alert ? 'text-warning' : 'text-accent-text')}>
            {note}
          </span>
        )}
      </div>
    </div>
  )
}

type ConsoleProps = {
  header: ReactNode
  aside?: ReactNode
  stats?: Stat[]
  /** Lets menus inside extend past the frame, which would otherwise clip them. */
  overflowVisible?: boolean
  /** Gives the side rail most of the width, for content that is only a short list. */
  wideAside?: boolean
  /** Gives the side rail a quarter of the row, for a list with many columns. */
  narrowAside?: boolean
  /** With `wideAside`, how wide the list's columns add up to, which it gets if it can. */
  listWidth?: string
  children: ReactNode
}

/** The main instrument frame: a header, content, optional side rail and a stat strip. */
export function Console(props: ConsoleProps) {
  const { header, aside, stats, overflowVisible, wideAside, narrowAside, listWidth, children } = props
  return (
    <Card
      className={cn(
        'gap-0 rounded-2xl py-0',
        // Clip rather than hide, since hidden would stop the inspector below from sticking.
        overflowVisible ? 'relative z-20 overflow-visible' : 'overflow-clip',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-4">{header}</div>
      <div className="flex flex-wrap">
        <div
          style={listWidth ? ({ '--list-width': listWidth } as CSSProperties) : undefined}
          className={cn(
            'min-w-0',
            !wideAside
              ? 'flex-[999_1_640px]'
              : listWidth
                // As wide as its columns, up to half the row, so long names don't squeeze the inspector.
                ? 'flex-[1_1_360px] lg:min-w-90 lg:flex-[1_1_var(--list-width)] lg:max-w-1/2'
                : 'flex-[1_1_360px] lg:max-w-105',
          )}
        >
          {children}
        </div>
        {aside && (
          <aside
            aria-label="Inspector"
            className={cn(
              'min-w-0 border-t lg:border-t-0 lg:border-l',
              wideAside
                ? 'flex-[999_1_480px]'
                : narrowAside
                  ? 'flex-[1_1_360px] lg:flex-[0_0_25%]'
                  : 'flex-[1_1_360px] lg:max-w-105',
            )}
          >
            {/* Stays in view while the list beside it scrolls, and scrolls itself if it's taller than the window. */}
            <div className="lg:sticky lg:top-4 lg:max-h-[calc(100svh-2rem)] lg:overflow-y-auto">
              {aside}
            </div>
          </aside>
        )}
      </div>
      {stats && (
        <div className="flex flex-wrap border-t">
          {stats.map((stat) => (
            <StatCell key={stat.label} {...stat} />
          ))}
        </div>
      )}
    </Card>
  )
}

/** A small mono status pill, with a pulsing dot when it is live. */
export function Pill({ children, live = false }: { children: ReactNode; live?: boolean }) {
  return (
    <Badge variant="secondary" className="gap-1.5 bg-accent-subtle font-mono text-accent-text">
      <span className="relative size-1.5">
        {live && <span aria-hidden className="ps-pulse absolute inset-0 rounded-full border border-primary" />}
        <span aria-hidden className="absolute inset-0 rounded-full bg-primary" />
      </span>
      {children}
    </Badge>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[13px] tracking-[0.08em] text-accent-text uppercase">{children}</p>
  )
}

/** A compact mono tag for a type's kind, like the severity tags in a detection feed. */
export function Tag({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        'min-w-10 rounded-sm px-1.5 font-mono text-[11px]',
        alert ? 'bg-warning-subtle text-warning' : 'bg-accent text-text-secondary',
      )}
    >
      {children}
    </Badge>
  )
}
