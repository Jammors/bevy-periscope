import { useCallback, useMemo, useState } from 'react'
import { ChevronRight, CopyPlus } from 'lucide-react'
import {
  CHILD_OF_COMPONENT,
  despawnEntity,
  duplicateEntity,
  entityLabel,
  insertComponent,
  inspectEntity,
  IS_RESOURCE,
  NAME_COMPONENT,
  removeComponent,
  type Connection,
  type EntityId,
} from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { ConfirmButton, ConfirmDialog } from '@/components/ConfirmButton'
import { Pill, Tag } from '@/components/Console'
import { CopyButton } from '@/components/CopyButton'
import { EditableValue, EditButton } from '@/components/EditableValue'
import { UnreadableValue } from '@/components/UnreadableValue'
import { ValuePreview } from '@/components/ValuePreview'
import { WatchButton } from '@/components/WatchPanel'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useEntityWatch } from '@/lib/useEntityWatch'
import { despawnPrompt } from '@/lib/prompts'
import { useLoad } from '@/lib/useLoad'
import { useCopy } from '@/lib/useCopy'
import { useToast } from '@/lib/toast'
import { useRowNavigation } from '@/lib/useRowNavigation'
import { useWatchList } from '@/lib/watchList'
import { ANY_TYPE, useNotifyWorldChange, useRefreshOnChange } from '@/lib/worldChanges'
import { cn } from '@/lib/utils'
import { defaultValue } from '@/schema/edit'
import {
  componentTypes,
  isEngineCrate,
  kindLabel,
  matchesName,
  resolveComponent,
  shortName,
} from '@/schema/registry'
import { LoadingPanel } from '@/components/Loading'
import { ParentRow } from '@/views/ParentRow'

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
  /** Called with the copy Duplicate spawned, so the page can open it. */
  onDuplicated?: (entity: EntityId) => void
  /** Called on h or ← from a closed component, to go back to the list beside the inspector. */
  onBack?: () => void
}

function removePrompt(name: string, entity: EntityId) {
  return {
    label: `Remove ${name}`,
    title: `Remove ${name}?`,
    description: `This removes ${name} from ${entityLabel(entity)} in the running app, and its value is lost.`,
  }
}

function watchItem(entity: EntityId, entityName: string | undefined, typePath: string, name: string) {
  return {
    kind: 'component',
    entity,
    component: typePath,
    label: `${entityName ?? entityLabel(entity)} · ${name}`,
  } as const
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
  editing: boolean
  onEditingChange: (editing: boolean) => void
  canRemove: boolean
  onChanged: () => void
  onCopy: () => void
  rowProps: ReturnType<typeof useRowNavigation>['rowProps']
}

function ComponentRow(props: ComponentRowProps) {
  const { connection, entity, entityName, typePath, value, open, onOpenChange, onChanged } = props
  const { client, registry, methods } = connection
  const name = shortName(registry, typePath)

  return (
    <Card size="sm" className={ROW_CLASS}>
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex items-center pr-3">
          <CollapsibleTrigger
            {...props.rowProps(typePath)}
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
              // The row places the value on the right, so the highlight covers only the value.
              <span className="min-w-0 flex-1 text-right">
                {/* Keyed by entity, so moving to another entity isn't taken for a change. */}
                <ValuePreview key={String(entity)} registry={registry} typePath={typePath} value={value} />
              </span>
            )}
          </CollapsibleTrigger>
          {methods.has('world.mutate_components') && (
            <EditButton
              name={name}
              editing={props.editing}
              // Opens a closed row too, like e.
              onClick={() => {
                if (!props.editing) {
                  onOpenChange(true)
                }
                props.onEditingChange(!props.editing)
              }}
            />
          )}
          <CopyButton name={name} onCopy={props.onCopy} />
          <WatchButton item={watchItem(entity, entityName, typePath, name)} />
        </div>
        {/* Stays mounted, so collapsing a row keeps any unsaved edit. */}
        <CollapsibleContent keepMounted>
          <CardContent className="px-5 pt-1 pb-3">
            <EditableValue
              // Keyed by entity, so values don't light up as changed when moving between entities.
              key={String(entity)}
              client={client}
              registry={registry}
              target={{ entity, component: typePath }}
              typePath={typePath}
              value={value}
              readOnly={!methods.has('world.mutate_components')}
              onSaved={onChanged}
              editing={props.editing}
            />
            {props.canRemove && (
              <ConfirmButton
                {...removePrompt(name, entity)}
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

/** The parent a ChildOf value names, if it's an entity ID. */
function parentId(value: unknown): EntityId | undefined {
  return typeof value === 'number' || typeof value === 'bigint' ? value : undefined
}

/** A copy of `set` with `member` in it or not. */
function withMember(set: Set<string>, member: string, present: boolean) {
  const next = new Set(set)
  if (present) {
    next.add(member)
  } else {
    next.delete(member)
  }
  return next
}

/** Ignores values for components the entity has since lost. */
function pick(values: Record<string, unknown> | undefined, components: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(values ?? {}).filter(([key]) => key in components))
}

function isEngineType(typePath: string) {
  return isEngineCrate(typePath.split('::')[0])
}

export function Inspector(props: InspectorProps) {
  const { connection, entity, active, onDespawned, onDuplicated, onBack } = props
  const { client, registry, methods } = connection
  const load = useCallback(() => inspectEntity(client, entity), [client, entity])
  const details = useLoad(load)
  const notifyChange = useNotifyWorldChange()
  useRefreshOnChange(details.reload)
  const watched = useMemo(
    () => details.data && Object.keys(details.data.components),
    [details.data],
  )
  const present = useMemo(
    () => details.data && [...Object.keys(details.data.components), ...Object.keys(details.data.errors)],
    [details.data],
  )
  const watch = useEntityWatch({
    connection,
    entity,
    components: watched,
    present,
    active,
    onStructureChange: details.reload,
  })
  // Kept by type, so a component stays open while moving between entities.
  const [open, setOpen] = useState<Set<string>>(new Set())
  // Kept by type like `open`, so e can start an edit from outside the row.
  const [editing, setEditing] = useState<Set<string>>(new Set())
  // The component d asked to remove, while its confirmation is open.
  const [removing, setRemoving] = useState<string>()
  const [filter, setFilter] = useState('')
  const { toggle } = useWatchList()
  const copy = useCopy()
  const toast = useToast()
  const [duplicating, setDuplicating] = useState(false)

  // Worked out before the early returns below, since the row keys feed a hook.
  const components = details.data?.components ?? {}
  const errors = details.data?.errors ?? {}
  // Bevy crashes the app if a resource's entity is despawned or loses IsResource.
  const holdsResource = IS_RESOURCE in components || IS_RESOURCE in errors
  const canRemove = methods.has('world.remove_components') && !holdsResource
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
    setOpen((current) => withMember(current, typePath, isOpen))
  }

  function copyComponent(typePath: string) {
    const value = entries.find(([candidate]) => candidate === typePath)?.[1]
    void copy(shortName(registry, typePath), value)
  }

  async function duplicate() {
    setDuplicating(true)
    try {
      const { entity: copied, skipped } = await duplicateEntity(client, entity)
      notifyChange(ANY_TYPE)
      onDuplicated?.(copied)
      const name = entityName ?? entityLabel(entity)
      toast(
        skipped.length === 0
          ? `Duplicated ${name} as ${entityLabel(copied)}`
          : `Duplicated ${name}, without ${skipped.map((typePath) => shortName(registry, typePath)).join(', ')}`,
        { error: skipped.length > 0 },
      )
    } catch (error) {
      toast(`Couldn't duplicate: ${error instanceof Error ? error.message : String(error)}`, { error: true })
    } finally {
      setDuplicating(false)
    }
  }

  const { body, rowProps } = useRowNavigation<HTMLDivElement>({
    keys: [...own, ...engine].map(([typePath]) => typePath),
    onAction: (typePath, action) => {
      if (action === 'collapse' && !open.has(typePath)) {
        onBack?.()
      } else {
        setRowOpen(typePath, action === 'open' ? !open.has(typePath) : action === 'expand')
      }
    },
    rowKeys: {
      e: (typePath) => {
        if (methods.has('world.mutate_components')) {
          setRowOpen(typePath, true)
          setEditing((current) => withMember(current, typePath, true))
        }
      },
      p: (typePath) => toggle(watchItem(entity, entityName, typePath, shortName(registry, typePath))),
      y: copyComponent,
      d: (typePath) => {
        if (canRemove) {
          setRemoving(typePath)
        }
      },
    },
  })

  if (details.status === 'failed') {
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        {details.error}
      </p>
    )
  }
  if (!details.data) {
    return <LoadingPanel label="Reading components…" className="h-40" />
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
        editing={editing.has(typePath)}
        onEditingChange={(isEditing) => setEditing((current) => withMember(current, typePath, isEditing))}
        onChanged={() => notifyChange(typePath)}
        onCopy={() => copyComponent(typePath)}
        canRemove={canRemove}
        rowProps={rowProps}
      />
    ))
  }

  return (
    <div ref={body} className="flex flex-col">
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
            <CopyButton
              name={entityName ?? entityLabel(entity)}
              // Every component BRP could read, keyed by type, as world.spawn_entity takes them.
              onCopy={() => void copy(entityName ?? entityLabel(entity), Object.fromEntries(entries))}
            />
            {methods.has('world.spawn_entity') && !holdsResource && (
              <Button
                variant="ghost"
                size="sm"
                disabled={duplicating}
                title="Spawn a copy of this entity, without its children"
                onClick={duplicate}
              >
                <CopyPlus />
                Duplicate
              </Button>
            )}
            {methods.has('world.despawn_entity') && !holdsResource && (
              <ConfirmButton
                {...despawnPrompt(entity)}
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

      {holdsResource && (
        <p className="shrink-0 border-b bg-muted/50 px-5 py-3 text-xs text-text-secondary">
          This entity holds one of the app's resources, so it can't be despawned and its
          components can't be removed here. Change the resource on the Resources tab.
        </p>
      )}
      {!holdsResource && (
        <ParentRow
          // A new entity starts with nothing being changed.
          key={String(entity)}
          connection={connection}
          entity={entity}
          parent={parentId(components[CHILD_OF_COMPONENT])}
          onChanged={() => notifyChange(CHILD_OF_COMPONENT)}
        />
      )}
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
            <UnreadableValue registry={registry} typePath={typePath} message={error.message} />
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
            // Not IsResource, which would make this entity hold a resource.
            options={componentTypes(registry).filter(({ typePath }) => typePath !== IS_RESOURCE)}
            resolve={(text) => resolveComponent(registry, text)}
            template={(typePath) => defaultValue(registry, typePath)}
            onAdd={(typePath, value) => insertComponent(client, entity, typePath, value)}
            onAdded={() => notifyChange(ANY_TYPE)}
          />
        </div>
      )}
      {/* For d, which asks first, just like each component's Remove button. */}
      <ConfirmDialog
        {...removePrompt(removing === undefined ? '' : shortName(registry, removing), entity)}
        open={removing !== undefined}
        onOpenChange={(isOpen) => !isOpen && setRemoving(undefined)}
        onConfirm={() => removeComponent(client, entity, removing!)}
        onDone={() => notifyChange(removing!)}
      />
    </div>
  )
}
