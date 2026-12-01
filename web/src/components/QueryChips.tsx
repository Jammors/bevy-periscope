import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Field, Query } from '@/query/model'
import { type Registry, shortName } from '@/schema/registry'

type ListKey = 'columns' | 'with' | 'without' | 'has'

type Chip = { key: string; text: string; title?: string; remove: () => Query }

type QueryChipsProps = {
  query: Query
  registry: Registry
  /** Shows a remove button on each chip. Without it, the chips are a read-only summary. */
  onChange?: (query: Query) => void
}

/** A query as rows of chips, read the same way in the builder and in its folded summary. */
export function QueryChips({ query, registry, onChange }: QueryChipsProps) {
  const short = (typePath: string) => shortName(registry, typePath)
  const field = ({ component, path }: Field) => (path ? `${short(component)}.${path}` : short(component))
  const list = (label: string, key: ListKey) => ({
    label,
    chips: query[key].map(
      (typePath): Chip => ({
        key: typePath,
        text: short(typePath),
        title: typePath,
        remove: () => ({ ...query, [key]: query[key].filter((value) => value !== typePath) }),
      }),
    ),
  })
  const parts = [
    list('Columns', 'columns'),
    list('With', 'with'),
    list('Without', 'without'),
    list('Has', 'has'),
    {
      label: 'Where',
      chips: query.filters.map(
        (filter, index): Chip => ({
          key: String(index),
          text: `${field(filter)} ${filter.operator} ${filter.value}`,
          remove: () => ({ ...query, filters: query.filters.filter((_, i) => i !== index) }),
        }),
      ),
    },
    {
      label: 'Sorted by',
      chips: query.sort
        ? [
            {
              key: 'sort',
              text: `${field(query.sort)} ${query.sort.descending ? '↓' : '↑'}`,
              remove: () => ({ ...query, sort: undefined }),
            },
          ]
        : [],
    },
  ].filter(({ chips }) => chips.length > 0)

  if (parts.length === 0) {
    return <p className="text-sm text-text-secondary">Every entity</p>
  }
  return (
    <dl className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {parts.map(({ label, chips }) => (
        <div key={label} className="flex flex-wrap items-center gap-1.5">
          <dt className="text-[13px] text-text-secondary">{label}</dt>
          {chips.map(({ key, text, title, remove }) => (
            <dd
              key={key}
              title={title}
              className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 font-mono text-xs"
            >
              {text}
              {onChange && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${text} from ${label}`}
                  // Sized to the chip it sits in.
                  className="-mr-1 size-4 rounded-sm text-text-secondary hover:bg-background"
                  onClick={() => onChange(remove())}
                >
                  <X />
                </Button>
              )}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  )
}
