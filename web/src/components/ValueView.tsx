import { stringifyJson } from '@/brp/json'
import { cn } from '@/lib/utils'
import { useChangeCount, useCountUp } from '@/lib/useValueChange'

const MAX_ITEMS = 100

function dataColor(value: unknown) {
  switch (typeof value) {
    case 'number':
    case 'bigint':
      return 'text-data-number'
    case 'string':
      return 'text-data-string'
    case 'boolean':
      return 'text-data-boolean'
    default:
      return 'text-text-tertiary'
  }
}

/** Lights up when it changes, and a number counts to its new value. */
function Primitive({ value }: { value: unknown }) {
  const text = stringifyJson(value)
  const changes = useChangeCount(text)
  const shown = useCountUp(value, text)
  return (
    <span
      // A new key restarts the animation on each change.
      key={changes}
      className={cn(
        'block w-fit max-w-full font-mono text-xs/[18px] break-all tabular-nums',
        dataColor(value),
        changes > 0 && 'ps-changed',
      )}
    >
      {shown}
    </span>
  )
}

/** Text that lights up when it changes, like a value in the inspector, for a preview or a cell. */
export function ChangingText({ text, className }: { text: string; className?: string }) {
  const changes = useChangeCount(text)
  return (
    <span key={changes} className={cn(className, changes > 0 && 'ps-changed')}>
      {text}
    </span>
  )
}

/** Read-only display of a reflected value, coloured by data type. */
export function ValueView({ value }: { value: unknown }) {
  if (typeof value !== 'object' || value === null) {
    return <Primitive value={value} />
  }

  const entries = Object.entries(value)
  if (entries.length === 0) {
    return (
      <span className="block font-mono text-xs/[18px] text-text-tertiary">
        {Array.isArray(value) ? '[]' : '{}'}
      </span>
    )
  }

  const hidden = entries.length - MAX_ITEMS
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      {entries.slice(0, MAX_ITEMS).map(([key, item]) => (
        <div key={key} className="col-span-2 grid grid-cols-subgrid">
          <dt className="font-mono text-xs/[18px] text-data-key">{key}</dt>
          <dd className="min-w-0">
            <ValueView value={item} />
          </dd>
        </div>
      ))}
      {hidden > 0 && (
        <p className="col-span-2 text-xs text-text-tertiary">{hidden} more not shown</p>
      )}
    </dl>
  )
}
