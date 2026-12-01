import { useState } from 'react'
import { ChevronRight, ChevronsLeft, Pin, X } from 'lucide-react'
import { type Connection, NAME_COMPONENT } from '@/brp/world'
import { EditableValue, EditButton } from '@/components/EditableValue'
import { Hint } from '@/components/Hint'
import { PreviewLine } from '@/components/ValuePreview'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { useShortcuts } from '@/lib/shortcuts'
import { useWatchedValues } from '@/lib/useWatchedValues'
import { cn } from '@/lib/utils'
import { useWatchList, type WatchItem, watchKey } from '@/lib/watchList'
import { useNotifyWorldChange } from '@/lib/worldChanges'
import { entityTree, previewParts } from '@/schema/preview'
import { type Registry, shortName } from '@/schema/registry'
import { buildTree } from '@/schema/tree'

type WatchPanelProps = {
  connection: Connection
  /** False while the app is unreachable, which pauses reading. */
  active: boolean
}

const OPEN_KEY = 'periscope-watch-open'

/** Whether the sidebar was left open, which is only a convenience, so storage errors don't matter. */
function loadOpen() {
  try {
    return localStorage.getItem(OPEN_KEY) === 'true'
  } catch {
    return false
  }
}

function saveOpen(open: boolean) {
  try {
    localStorage.setItem(OPEN_KEY, String(open))
  } catch {
    // Private windows can refuse storage. The sidebar just starts closed next time.
  }
}

type WatchEditorProps = {
  connection: Connection
  item: WatchItem
  value: unknown
  editing: boolean
}

/** Whether the app lets Periscope write this pinned value. A whole entity has no one value. */
function canEdit({ methods }: Connection, item: WatchItem) {
  return item.kind === 'component'
    ? methods.has('world.mutate_components')
    : item.kind === 'resource' && methods.has('world.mutate_resources')
}

type PinnedComponentProps = { connection: Connection; item: WatchItem & { kind: 'component' }; name: string; value: unknown }

/** One component of a pinned entity, with its own heading and pencil. */
function PinnedComponent({ connection, item, name, value }: PinnedComponentProps) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="flex flex-col gap-1 py-2 first:pt-0">
      <div className="flex items-center justify-between gap-2">
        <p title={item.component} className="text-[13px] font-medium">
          {name}
        </p>
        {canEdit(connection, item) && (
          <EditButton name={item.label} editing={editing} onClick={() => setEditing(!editing)} />
        )}
      </div>
      <WatchEditor connection={connection} item={item} value={value} editing={editing} />
    </div>
  )
}

/** The pinned value with the inspector's editor. A draft survives the value changing live. */
function WatchEditor({ connection, item, value, editing }: WatchEditorProps) {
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
            <PinnedComponent
              key={component}
              connection={connection}
              item={{ kind: 'component', entity: item.entity, component, label: `${item.label} · ${name}` }}
              name={name}
              value={componentValue}
            />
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
        value={value}
        readOnly={!methods.has('world.mutate_components')}
        onSaved={() => notifyChange(item.component)}
        editing={editing}
      />
    )
  }
  return (
    <EditableValue
      client={client}
      registry={registry}
      target={{ resource: item.resource }}
      typePath={item.resource}
      value={value}
      readOnly={!methods.has('world.mutate_resources')}
      onSaved={() => notifyChange(item.resource)}
      editing={editing}
    />
  )
}

/** A one-line summary. A whole entity lists its components by short name. */
function preview(registry: Registry, item: WatchItem, value: unknown) {
  if (item.kind !== 'entity') {
    const typePath = item.kind === 'component' ? item.component : item.resource
    return previewParts(buildTree(registry, typePath, value))
  }
  const components = Object.entries(value as Record<string, unknown>)
    .filter(([component]) => component !== NAME_COMPONENT)
    .map(([typePath, componentValue]) => ({
      typePath,
      name: shortName(registry, typePath),
      value: componentValue,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
  return previewParts(entityTree(registry, components))
}

/**
 * The values pinned from inspectors, kept live on every tab in a sidebar on the left. Closed,
 * it's a strip with the pin count. Open, wide screens make room for it, and narrow ones show
 * it over the page. The strip is always there, so pinning never moves the page.
 */
export function WatchPanel({ connection, active }: WatchPanelProps) {
  const { items, remove, clear } = useWatchList()
  const watched = useWatchedValues(connection.client, items, active)
  const [shown, setShown] = useState(loadOpen)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<Set<string>>(new Set())

  function setEditingKey(key: string, isEditing: boolean) {
    const next = new Set(editing)
    if (isEditing) {
      next.add(key)
    } else {
      next.delete(key)
    }
    setEditing(next)
  }

  function toggleShown() {
    setShown(!shown)
    saveOpen(!shown)
  }
  useShortcuts({ w: toggleShown }, true)

  function toggleOpen(key: string) {
    const next = new Set(open)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    setOpen(next)
  }

  // Keyed by the count, so it pops when a pin is added while the sidebar is closed.
  const count = (
    <Badge
      key={items.length}
      variant="secondary"
      className="bg-accent-subtle font-mono text-accent-text animate-in zoom-in-50 duration-300"
    >
      {items.length}
    </Badge>
  )

  return (
    // Holds the sidebar's place in the page, so the page narrows to fit it on wide screens.
    // Marked while open, so the header can centre its tabs on the page beside it instead of the window.
    <div data-watch-shown={shown || undefined} className={cn('shrink-0', shown ? 'w-12 lg:w-80' : 'w-12')}>
      <section
        aria-label="Watching"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex flex-col border-r bg-card',
          shown ? 'w-80 max-w-[85vw] shadow-lg lg:shadow-none' : 'w-12',
        )}
      >
        {shown ? (
          <div className="flex items-center gap-2 border-b py-3 pr-2 pl-4">
            <Pin aria-hidden className="size-4 shrink-0 text-primary" />
            <span className="text-[15px] font-semibold">Watching</span>
            {count}
            <span className="flex-1" />
            {items.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clear}>
                Clear all
              </Button>
            )}
            <Hint text="Hide watched values (w)">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-expanded
                aria-label="Hide watched values"
                onClick={toggleShown}
              >
                <ChevronsLeft />
              </Button>
            </Hint>
          </div>
        ) : (
          <Hint text="Show watched values (w)">
            <button
              type="button"
              aria-expanded={false}
              aria-label="Show watched values"
              className="flex flex-col items-center gap-1.5 py-3 hover:bg-surface-hover"
              onClick={toggleShown}
            >
              <Pin aria-hidden className="size-4 text-primary" />
              {count}
            </button>
          </Hint>
        )}
        {shown && (
          <>
            {watched && (
              <p className="border-b px-4 py-1.5 text-xs text-text-tertiary">
                Read in {Math.round(watched.durationMs)}ms
              </p>
            )}
            {items.length === 0 && (
              // Near the top rather than centred, since the panel runs the full height of the page.
              <Empty className="flex-none py-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Pin />
                  </EmptyMedia>
                  <EmptyTitle>Nothing pinned yet</EmptyTitle>
                  <EmptyDescription>Use a pin button, or press p on a row, to keep a value live here.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {items.map((item) => {
                const key = watchKey(item)
                const reading = watched?.readings.get(key)
                const isOpen = open.has(key) && reading?.error === undefined
                return (
                  <li key={key} className="border-b">
                    <div className="flex items-start gap-1 pr-2">
                      {/* Narrow, so the value goes under its label rather than beside it. */}
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={`${item.label} value`}
                        className="flex min-w-0 flex-1 items-start gap-2 py-2 pl-3 text-left hover:bg-surface-hover"
                        onClick={() => toggleOpen(key)}
                      >
                        <ChevronRight
                          aria-hidden
                          className={cn('mt-0.5 size-3.5 shrink-0 text-text-tertiary', isOpen && 'rotate-90')}
                        />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-[13px] font-medium">{item.label}</span>
                          {!isOpen && (
                            <span
                              className={cn(
                                'truncate font-mono text-xs',
                                reading?.error === undefined ? 'text-text-tertiary' : 'text-warning',
                              )}
                            >
                              {reading === undefined
                                ? 'Reading…'
                                : (reading.error ?? (
                                    <PreviewLine parts={preview(connection.registry, item, reading.value)} />
                                  ))}
                            </span>
                          )}
                        </span>
                      </button>
                      {reading?.error === undefined && canEdit(connection, item) && (
                        <span className="mt-1">
                          <EditButton
                            name={item.label}
                            editing={editing.has(key)}
                            // Opens a closed row too, like the inspector's pencil.
                            onClick={() => {
                              if (!editing.has(key) && !open.has(key)) {
                                toggleOpen(key)
                              }
                              setEditingKey(key, !editing.has(key))
                            }}
                          />
                        </span>
                      )}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="mt-1"
                        aria-label={`Stop watching ${item.label}`}
                        onClick={() => remove(key)}
                      >
                        <X />
                      </Button>
                    </div>
                    {isOpen && reading && (
                      <div className="px-4 pt-1 pb-3">
                        <WatchEditor
                          connection={connection}
                          item={item}
                          value={reading.value}
                          editing={editing.has(key)}
                        />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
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
    <Hint text={watching ? 'Stop watching' : 'Keep this live in the Watch panel'}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Watch ${item.label}`}
        aria-pressed={watching}
        className={cn('shrink-0', watching ? 'text-primary' : 'text-text-tertiary')}
        onClick={() => toggle(item)}
      >
        <Pin className={cn(watching && 'fill-current')} />
      </Button>
    </Hint>
  )
}
