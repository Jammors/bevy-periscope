import { useCallback, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  describeReadError,
  despawnEntity,
  displayValue,
  entityLabel,
  insertComponent,
  inspectEntity,
  NAME_COMPONENT,
  removeComponent,
  type Connection,
  type EntityId,
} from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { ConfirmButton } from '@/components/ConfirmButton'
import { Pill, Tag } from '@/components/Console'
import { EditableValue } from '@/components/EditableValue'
import { WatchButton } from '@/components/WatchPanel'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { valuePreview } from '@/lib/preview'
import { useEntityWatch } from '@/lib/useEntityWatch'
import { useLoad } from '@/lib/useLoad'
import { ANY_TYPE, useNotifyWorldChange, useRefreshOnChange } from '@/lib/worldChanges'
import { cn } from '@/lib/utils'
import { defaultValue, labelVectors } from '@/schema/edit'
import {
  componentTypes,
  isEngineCrate,
  kindLabel,
  matchesName,
  resolveComponent,
  shortName,
} from '@/schema/registry'

/** Above this many components, the inspector offers a filter. */
const FILTER_THRESHOLD = 6

// Rows must not shrink, or a long list squashes them instead of scrolling.
const ROW_CLASS = 'shrink-0 gap-0 rounded-none border-b bg-transparent py-0 ring-0'

type InspectorProps = {
  connection: Connection
  entity: EntityId
  /** Whether this inspector is on screen, and so worth watching live. */
  active: boolean
  onDespawned?: () => void
}

type ComponentRowProps = {
  connection: Connection
  entity: EntityId
  /** How the Watch panel names the entity, if it has a Name. */
  entityName?: string
  typePath: string
  value: unknown
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}

function ComponentRow(props: ComponentRowProps) {
  const { connection, entity, entityName, typePath, value, open, onOpenChange, onChanged } = props
  const { client, registry, methods } = connection
  const name = shortName(registry, typePath)
  const display = labelVectors(registry, typePath, displayValue(typePath, value))

  return (
    <Card size="sm" className={ROW_CLASS}>
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex items-center pr-3">
          <CollapsibleTrigger
            aria-label={`${name} details`}
            className="flex h-10 min-w-0 flex-1 items-center gap-2 px-5 text-left hover:bg-surface-hover"
          >
            <ChevronRight
              aria-hidden
              className={cn('size-3.5 shrink-0 text-text-tertiary', open && 'rotate-90')}
            />
            <Tag>{kindLabel(registry, typePath)}</Tag>
            <CardTitle title={typePath} className="shrink-0 text-[13px] font-medium">
              {name}
            </CardTitle>
            {!open && (
              <span className="min-w-0 flex-1 truncate text-right font-mono text-xs text-text-tertiary">
                {valuePreview(display)}
              </span>
            )}
          </CollapsibleTrigger>
          <WatchButton
            item={{
              kind: 'component',
              entity,
              component: typePath,
              label: `${entityName ?? entityLabel(entity)} · ${name}`,
            }}
          />
        </div>
        {/* Stays mounted, so collapsing a row keeps any unsaved edit. */}
        <CollapsibleContent keepMounted>
          <CardContent className="px-5 pt-1 pb-3">
            <EditableValue
              client={client}
              registry={registry}
              target={{ entity, component: typePath }}
              typePath={typePath}
              name={name}
              value={value}
              display={display}
              readOnly={!methods.has('world.mutate_components')}
              onSaved={onChanged}
            />
            {methods.has('world.remove_components') && (
              <ConfirmButton
                label={`Remove ${name}`}
                title={`Remove ${name}?`}
                description={`This removes ${name} from ${entityLabel(entity)} in the running app, and its value is lost.`}
                onConfirm={() => removeComponent(client, entity, typePath)}
                onDone={onChanged}
              />
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  )
}

/** Ignores values for components the entity has since lost. */
function pick(values: Record<string, unknown> | undefined, components: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(values ?? {}).filter(([key]) => key in components))
}

function isEngineType(typePath: string) {
  return isEngineCrate(typePath.split('::')[0])
}

export function Inspector({ connection, entity, active, onDespawned }: InspectorProps) {
  const { client, registry, methods } = connection
  const load = useCallback(() => inspectEntity(client, entity), [client, entity])
  const details = useLoad(load)
  const notifyChange = useNotifyWorldChange()
  useRefreshOnChange(details.reload)
  const watched = useMemo(
    () => details.data && Object.keys(details.data.components),
    [details.data],
  )
  const watch = useEntityWatch({
    connection,
    entity,
    components: watched,
    active,
    onStructureChange: details.reload,
  })
  // Kept by type, so a component stays open while moving between entities.
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')

  if (details.status === 'failed') {
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        {details.error}
      </p>
    )
  }
  if (!details.data) {
    return <p className="p-5 text-sm text-text-secondary">Loading…</p>
  }

  const { components, errors } = details.data
  const named = components[NAME_COMPONENT]
  const entityName = typeof named === 'string' ? named : undefined
  const entries = Object.entries({ ...components, ...pick(watch.values, components) }).toSorted(([a], [b]) =>
    shortName(registry, a).localeCompare(shortName(registry, b)),
  )
  const failed = Object.entries(errors)
  const total = entries.length + failed.length
  const visible = entries.filter(([typePath]) => matchesName(registry, typePath, filter))
  const unreadable = failed.filter(([typePath]) => matchesName(registry, typePath, filter))
  const own = visible.filter(([typePath]) => !isEngineType(typePath))
  const engine = visible.filter(([typePath]) => isEngineType(typePath))
  const allOpen = visible.length > 0 && visible.every(([typePath]) => open.has(typePath))

  function setRowOpen(typePath: string, isOpen: boolean) {
    const next = new Set(open)
    if (isOpen) {
      next.add(typePath)
    } else {
      next.delete(typePath)
    }
    setOpen(next)
  }

  function toggleAll() {
    setOpen(allOpen ? new Set() : new Set(visible.map(([typePath]) => typePath)))
  }

  function rows(list: [string, unknown][]) {
    return list.map(([typePath, value]) => (
      <ComponentRow
        key={typePath}
        connection={connection}
        entity={entity}
        entityName={entityName}
        typePath={typePath}
        value={value}
        open={open.has(typePath)}
        onOpenChange={(isOpen) => setRowOpen(typePath, isOpen)}
        onChanged={() => notifyChange(typePath)}
      />
    ))
  }

  return (
    <div className="flex flex-col lg:max-h-180 lg:overflow-y-auto">
      <div className="sticky top-0 z-10 flex shrink-0 flex-col gap-2 border-b bg-card px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold whitespace-nowrap">
              Inspector{' '}
              <span className="ml-1 font-mono text-xs font-normal text-text-tertiary">
                {entityLabel(entity)}
              </span>
            </p>
            {watch.live && <Pill live>LIVE</Pill>}
          </div>
          <div className="flex items-center gap-1">
            {methods.has('world.despawn_entity') && (
              <ConfirmButton
                label="Despawn"
                title={`Despawn ${entityLabel(entity)}?`}
                description="This removes the entity and its children from the running app. It can't be undone."
                onConfirm={() => despawnEntity(client, entity)}
                onDone={() => {
                  onDespawned?.()
                  notifyChange(ANY_TYPE)
                }}
              />
            )}
            <Button variant="ghost" size="sm" onClick={toggleAll}>
              {allOpen ? 'Collapse all' : 'Expand all'}
            </Button>
            <Button variant="outline" size="sm" onClick={details.reload}>
              Refresh
            </Button>
          </div>
        </div>
        {total > FILTER_THRESHOLD && (
          <SearchBar
            compact
            label="Filter components"
            placeholder={`Filter ${total} components`}
            value={filter}
            onChange={setFilter}
          />
        )}
      </div>

      {rows(own)}
      {unreadable.map(([typePath, error]) => (
        <Card key={typePath} size="sm" className={ROW_CLASS}>
          <CardHeader className="flex min-h-10 items-center gap-2 px-5 py-2">
            <Tag alert>OPAQUE</Tag>
            <CardTitle title={typePath} className="text-[13px] font-medium">
              {shortName(registry, typePath)}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-3">
            <p className="text-xs break-all text-muted-foreground" title={error.message}>
              {describeReadError(error.message)}
            </p>
          </CardContent>
        </Card>
      ))}
      {engine.length > 0 && (
        <p className="shrink-0 border-b px-5 pt-4 pb-1.5 font-mono text-[11px] tracking-[0.08em] text-text-tertiary uppercase">
          Bevy · {engine.length}
        </p>
      )}
      {rows(engine)}
      {visible.length + unreadable.length === 0 && (
        <p className="p-5 text-sm text-text-secondary">No components match this filter.</p>
      )}
      {methods.has('world.insert_components') && (
        <div className="shrink-0 px-5 py-4">
          <AddValueForm
            label="Add component"
            options={componentTypes(registry)}
            resolve={(text) => resolveComponent(registry, text)}
            template={(typePath) => defaultValue(registry, typePath)}
            onAdd={(typePath, value) => insertComponent(client, entity, typePath, value)}
            onAdded={() => notifyChange(ANY_TYPE)}
          />
        </div>
      )}
    </div>
  )
}
