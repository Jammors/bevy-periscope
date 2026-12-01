import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type LiveToggleProps = {
  live: boolean
  onChange: (live: boolean) => void
  /** Whether updates are running, which only happens while the view is visible. */
  running: boolean
}

/** Turns live refresh on and off. The dot pulses while updates are running. */
export function LiveToggle({ live, onChange, running }: LiveToggleProps) {
  return (
    <Hint text={live ? 'Stop refreshing' : 'Refresh every second'}>
      <Button
        variant="outline"
        size="sm"
        aria-pressed={live}
        className="aria-pressed:border-primary/40 aria-pressed:bg-accent-subtle aria-pressed:text-accent-text"
        onClick={() => onChange(!live)}
      >
        <span className="relative size-1.5">
          {live && running && (
            <span aria-hidden className="ps-pulse absolute inset-0 rounded-full border border-primary" />
          )}
          <span
            aria-hidden
            className={cn('absolute inset-0 rounded-full', live ? 'bg-primary' : 'bg-text-tertiary')}
          />
        </span>
        Live
      </Button>
    </Hint>
  )
}
