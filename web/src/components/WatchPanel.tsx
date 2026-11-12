import { useState } from 'react'
import { ChevronRight, Pin, X } from 'lucide-react'
import { type Connection, displayValue, NAME_COMPONENT } from '@/brp/world'
import { EditableValue } from '@/components/EditableValue'
import { Button } from '@/components/ui/button'
import { valuePreview } from '@/lib/preview'
import { useWatchedValues } from '@/lib/useWatchedValues'
import { cn } from '@/lib/utils'
import { useWatchList, type WatchItem, watchKey } from '@/lib/watchList'
import { useNotifyWorldChange } from '@/lib/worldChanges'
import { labelVectors } from '@/schema/edit'
import { type Registry, shortName } from '@/schema/registry'

type WatchPanelProps = {
  connection: Connection
  /** False while the app is unreachable, which pauses reading. */
  active: boolean
  /** Layout for the space around the panel, which is left out while nothing is watched. */
  className?: string
}

type WatchEditorProps = { connection: Connection; item: WatchItem; value: unknown }

/** The pinned value with the inspector's editor. A draft survives the value changing live. */
function WatchEditor({ connection, item, value }: WatchEditorProps) {
  const { client, registry, methods } = connection
  const notifyChange = useNotifyWorldChange()

  if (item.kind === 'entity') {
    // A whole entity reads as its components, each editable like a pinned component.
    const components = Object.entries(value as Record<string, unknown>).toSorted(([a], [b]) =>
      shortName(registry, a).localeCompare(shortName(registry, b)),
    )
    return (
      <div className="flex flex-col divide-y">
        {components.map(([component, componentValue]) => {
          const name = shortName(registry, component)
          return (
            <div key={component} className="flex flex-col gap-1 py-2 first:pt-0">
              <p title={component} className="text-[13px] font-medium">
                {name}
              </p>
              <WatchEditor
                connection={connection}
                item={{
                  kind: 'component',
                  entity: item.entity,
                  component,
                  label: `${item.label} · ${name}`,
                }}
                value={componentValue}
              />
            </div>
          )
        })}
      </div>
    )
  }
  if (item.kind === 'component') {
    return (
      <EditableValue
        client={client}
        registry={registry}
        target={{ entity: item.entity, component: item.component }}
        typePath={item.component}
        name={item.label}
        value={value}
        display={labelVectors(registry, item.component, displayValue(item.component, value))}
        readOnly={!methods.has('world.mutate_components')}
        onSaved={() => notifyChange(item.component)}
      />
    )
  }
  return (
    <EditableValue
      client={client}
      registry={registry}
      target={{ resource: item.resource }}
      typePath={item.resource}
      name={item.label}
      value={value}
      readOnly={!methods.has('world.mutate_resources')}
      onSaved={() => notifyChange(item.resource)}
    />
  )
}

/** A one-line summary. A whole entity lists its components by short name. */
function preview(registry: Registry, item: WatchItem, value: unknown) {
  if (item.kind !== 'entity') {
    return valuePreview(value)
  }
  const components = Object.entries(value as Record<string, unknown>)
    .filter(([component]) => component !== NAME_COMPONENT)
    .map(([component, componentValue]): [string, unknown] => [shortName(registry, component), componentValue])
    .toSorted(([a], [b]) => a.localeCompare(b))
  return valuePreview(Object.fromEntries(components))
}

/** The values pinned from inspectors, kept live above every tab. Hidden while empty. */
export function WatchPanel({ connection, active, className }: WatchPanelProps) {
  const { items, remove, clear } = useWatchList()
  const watched = useWatchedValues(connection.client, items, active)
  const [collapsed, setCollapsed] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())

  if (items.length === 0) {
    return null
  }

  function toggleOpen(key: string) {
    const next = new Set(open)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    setOpen(next)
  }

  return (
    <div className={className}>
      <section aria-label="Watching" className="rounded-2xl border bg-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
          <Pin aria-hidden className="size-4 text-primary" />
          <span className="text-[15px] font-semibold">Watching</span>
          <p className="flex-1 text-[13px] text-text-secondary">
            {items.length} {items.length === 1 ? 'value' : 'values'}
            {watched && ` · read in ${Math.round(watched.durationMs)}ms`}
          </p>
          <Button variant="ghost" size="sm" onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? 'Show' : 'Hide'}
          </Button>
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear all
          </Button>
        </div>
        {!collapsed && (
          <ul className="border-t">
            {items.map((item) => {
              const key = watchKey(item)
              const reading = watched?.readings.get(key)
              const isOpen = open.has(key) && reading?.error === undefined
              return (
                <li key={key} className="border-b last:border-b-0">
                  <div className="flex h-10 items-center gap-2 pr-3">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`${item.label} value`}
                      className="flex h-full min-w-0 flex-1 items-center gap-2 pl-5 text-left hover:bg-surface-hover"
                      onClick={() => toggleOpen(key)}
                    >
                      <ChevronRight
                        aria-hidden
                        className={cn('size-3.5 shrink-0 text-text-tertiary', isOpen && 'rotate-90')}
                      />
                      <span className="shrink-0 text-[13px] font-medium">{item.label}</span>
                      {!isOpen && (
                        <span
                          className={cn(
                            'min-w-0 flex-1 truncate text-right font-mono text-xs',
                            reading?.error === undefined ? 'text-text-tertiary' : 'text-warning',
                          )}
                        >
                          {reading === undefined
                            ? 'Reading…'
                            : (reading.error ?? preview(connection.registry, item, reading.value))}
                        </span>
                      )}
                    </button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Stop watching ${item.label}`}
                      onClick={() => remove(key)}
                    >
                      <X />
                    </Button>
                  </div>
                  {isOpen && reading && (
                    <div className="px-5 pt-1 pb-3">
                      <WatchEditor connection={connection} item={item} value={reading.value} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Pins a value to the Watch panel, or unpins it. */
export function WatchButton({ item }: { item: WatchItem }) {
  const { isWatched, toggle } = useWatchList()
  const watching = isWatched(item)
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Watch ${item.label}`}
      aria-pressed={watching}
      title={watching ? 'Stop watching' : 'Keep this live in the Watch panel'}
      className={cn('shrink-0', watching ? 'text-primary' : 'text-text-tertiary')}
      onClick={() => toggle(item)}
    >
      <Pin className={cn(watching && 'fill-current')} />
    </Button>
  )
}
