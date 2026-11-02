import { stringifyJson } from '@/brp/json'
import { cn } from '@/lib/utils'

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

function Primitive({ value }: { value: unknown }) {
  return (
    <span className={cn('block font-mono text-xs/[18px] break-all tabular-nums', dataColor(value))}>
      {stringifyJson(value)}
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
