import { Sigma } from 'lucide-react'
import { LoadingText } from '@/components/Loading'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import type { Total } from '@/query/totals'

export type TotalsState =
  | { status: 'loading' }
  | { status: 'ready'; matches: number; totals: Total[] }
  | { status: 'failed'; message: string }

type TotalsDialogProps = {
  state: TotalsState | undefined
  onOpenChange: (open: boolean) => void
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

function plural(count: number, one: string, many = `${one}s`) {
  return `${number.format(count)} ${count === 1 ? one : many}`
}

function Summary({ total }: { total: Total }) {
  if (total.kind === 'number') {
    return (
      <p className="font-mono text-xs text-text-secondary tabular-nums">
        min {number.format(total.min)} · max {number.format(total.max)} · average {number.format(total.mean)}
      </p>
    )
  }
  // Every value different, like names, says more as one line than as ten chips.
  if (total.distinct === total.count && total.count > 1) {
    return <p className="text-xs text-text-secondary">All {plural(total.count, 'value')} are different.</p>
  }
  const others = total.distinct - total.top.length
  return (
    <ul aria-label={`${total.label} values`} className="flex flex-wrap gap-1.5">
      {total.top.map(({ value, count }) => (
        <li key={value}>
          <Badge variant="outline" className="font-mono">
            {value} <span className="text-text-tertiary tabular-nums">{number.format(count)}</span>
          </Badge>
        </li>
      ))}
      {others > 0 && <li className="self-center text-xs text-text-tertiary">and {plural(others, 'other value')}</li>}
    </ul>
  )
}

/** Totals for every match of a query, worked out once when opened. */
export function TotalsDialog({ state, onOpenChange }: TotalsDialogProps) {
  return (
    <Dialog open={state !== undefined} onOpenChange={onOpenChange}>
      {/* Framed like the shortcuts and the palette. */}
      <DialogContent
        showCloseButton={false}
        className="top-[12svh] flex max-h-[76svh] translate-y-0 flex-col gap-0 overflow-hidden p-0 shadow-2xl sm:max-w-xl"
      >
        <div className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
          <Sigma aria-hidden className="size-4.5 shrink-0 text-text-tertiary" />
          <DialogTitle className="flex-1 text-base font-normal">
            {state?.status === 'ready' ? `Totals for ${plural(state.matches, 'match', 'matches')}` : 'Totals'}
          </DialogTitle>
          <Kbd>Esc</Kbd>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {state?.status === 'loading' && <LoadingText>Reading every match…</LoadingText>}
          {state?.status === 'failed' && <p role="alert" className="text-sm text-destructive">{state.message}</p>}
          {state?.status === 'ready' && state.totals.length === 0 && (
            <p className="text-sm text-text-secondary">
              None of the columns has a number, a yes or no, text or an enum to total.
            </p>
          )}
          {state?.status === 'ready' && state.totals.length > 0 && (
            <dl className="flex flex-col gap-4">
              {state.totals.map((total) => (
                <div key={total.label} className="flex flex-col gap-1.5">
                  <dt className="flex items-baseline gap-2">
                    <span className="font-mono text-sm">{total.label}</span>
                    <span className="text-xs text-text-tertiary">
                      {plural(total.count, 'value')}
                      {total.missing > 0 && `, ${number.format(total.missing)} without`}
                    </span>
                  </dt>
                  <dd>
                    <Summary total={total} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
