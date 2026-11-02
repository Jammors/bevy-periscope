import { stringifyJson } from '@/brp/json'

const MAX_ITEMS = 100

function Primitive({ value }: { value: unknown }) {
  return <span className="font-mono text-xs break-all">{stringifyJson(value)}</span>
}

/** Read-only display of a reflected value. */
export function ValueView({ value }: { value: unknown }) {
  if (typeof value !== 'object' || value === null) {
    return <Primitive value={value} />
  }

  const entries = Object.entries(value)
  if (entries.length === 0) {
    return <span className="font-mono text-xs">{Array.isArray(value) ? '[]' : '{}'}</span>
  }

  const hidden = entries.length - MAX_ITEMS
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      {entries.slice(0, MAX_ITEMS).map(([key, item]) => (
        <div key={key} className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-xs text-muted-foreground">{key}</dt>
          <dd className="min-w-0">
            <ValueView value={item} />
          </dd>
        </div>
      ))}
      {hidden > 0 && (
        <p className="col-span-2 text-xs text-muted-foreground">{hidden} more not shown</p>
      )}
    </dl>
  )
}
