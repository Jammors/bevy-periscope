import { useCallback, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  describeAddError,
  describeReadError,
  insertResource,
  loadResources,
  removeResource,
  type Connection,
  type ResourceEntry,
} from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { ConfirmButton } from '@/components/ConfirmButton'
import { Console, Pill, Tag } from '@/components/Console'
import { EditableValue } from '@/components/EditableValue'
import { Highlight } from '@/components/Highlight'
import { SearchBar } from '@/components/SearchBar'
import { WatchButton } from '@/components/WatchPanel'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { valuePreview } from '@/lib/preview'
import { useLoad } from '@/lib/useLoad'
import { useWatchedValues } from '@/lib/useWatchedValues'
import { defaultValue } from '@/schema/edit'
import { cn } from '@/lib/utils'
import { watchKey } from '@/lib/watchList'
import { type CrateGroup, groupByCrate, matchesName, shortName } from '@/schema/registry'

type CrateSectionProps = {
  group: CrateGroup<ResourceEntry>
  registry: Connection['registry']
  search: string
  selected: string | undefined
  onSelect: (typePath: string) => void
}

/** Engine crates start collapsed, and a search expands any section with a match. */
function CrateSection({ group, registry, search, selected, onSelect }: CrateSectionProps) {
  const [expanded, setExpanded] = useState(!group.engine)
  const open = search.trim() !== '' || expanded

  return (
    <Collapsible open={open} onOpenChange={setExpanded} className="flex flex-col gap-1">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="self-start" />}>
        <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
        <span className="font-mono">{group.crate}</span>
        <span className="text-muted-foreground">({group.items.length})</span>
      </CollapsibleTrigger>
      {/* One row per resource, all the same height, so the list reads top to bottom. */}
      <CollapsibleContent className="flex flex-col">
        {group.items.map((resource) => (
          <button
            key={resource.typePath}
            type="button"
            title={resource.typePath}
            aria-current={resource.typePath === selected || undefined}
            className="flex h-10 w-full min-w-0 items-center gap-4 rounded-md px-3 text-left hover:bg-surface-hover aria-[current]:bg-accent"
            onClick={() => onSelect(resource.typePath)}
          >
            <span className="shrink-0 text-sm font-medium">
              <Highlight text={shortName(registry, resource.typePath)} search={search} />
            </span>
            {resource.error === undefined ? (
              <span className="min-w-0 flex-1 truncate text-right font-mono text-xs text-text-tertiary">
                {valuePreview(resource.value)}
              </span>
            ) : (
              <span className="ml-auto">
                <Tag alert>OPAQUE</Tag>
              </span>
            )}
          </button>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

type ResourcePanelProps = {
  resource: ResourceEntry
  connection: Connection
  /** Whether the panel is on screen, and so worth keeping live. */
  active: boolean
  onSaved: () => void
}

/** Follows the selected resource live, by reading only that one, like the entity inspector. */
function ResourcePanel({ resource, connection, active, onSaved }: ResourcePanelProps) {
  const { client, registry, methods } = connection
  const name = shortName(registry, resource.typePath)
  const item = { kind: 'resource', resource: resource.typePath, label: name } as const
  const readable = resource.error === undefined
  const watched = useWatchedValues(client, readable ? [item] : [], active)
  const reading = watched?.readings.get(watchKey(item))

  return (
    <div className="p-4">
      <Card size="sm" className="bg-muted/50">
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle title={resource.typePath}>{name}</CardTitle>
            {reading && <Pill live>LIVE</Pill>}
            <span className="flex-1" />
            {readable && <WatchButton item={item} />}
          </div>
          <p className="font-mono text-xs break-all text-text-tertiary">{resource.typePath}</p>
        </CardHeader>
        <CardContent>
          {resource.error === undefined ? (
            <EditableValue
              client={client}
              registry={registry}
              target={{ resource: resource.typePath }}
              typePath={resource.typePath}
              name={name}
              // The live reading, until the first one arrives.
              value={reading && reading.error === undefined ? reading.value : resource.value}
              readOnly={!methods.has('world.mutate_resources')}
              onSaved={onSaved}
            />
          ) : (
            <p className="text-xs break-all text-muted-foreground" title={resource.error}>
              {describeReadError(resource.error)}
            </p>
          )}
          {methods.has('world.remove_resources') && (
            <ConfirmButton
              label={`Remove ${name}`}
              title={`Remove ${name}?`}
              description="This removes the resource from the running app. Systems that need it may stop working or panic."
              onConfirm={() => removeResource(client, resource.typePath)}
              onDone={onSaved}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export function Resources({ connection, active }: { connection: Connection; active: boolean }) {
  const { client, registry, methods } = connection
  // Timed, so the header can show how long reading every resource took.
  const load = useCallback(async () => {
    const started = performance.now()
    const loaded = await loadResources(client)
    return { ...loaded, durationMs: performance.now() - started }
  }, [client])
  const resources = useLoad(load)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string>()
  const [adding, setAdding] = useState(false)

  const sorted = useMemo(
    () =>
      (resources.data?.entries ?? []).toSorted((a, b) =>
        shortName(registry, a.typePath).localeCompare(shortName(registry, b.typePath)),
      ),
    [resources.data, registry],
  )
  const visible = sorted.filter((resource) => matchesName(registry, resource.typePath, search))
  const groups = groupByCrate(registry, visible)

  if (resources.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {resources.error}
      </p>
    )
  }

  const absent = resources.data?.absent ?? []
  const unreadable = sorted.filter((resource) => resource.error !== undefined).length
  // A removed resource drops out of the list, and so out of the inspector.
  const selectedResource = sorted.find((resource) => resource.typePath === selected)
  const canAdd = absent.length > 0 && methods.has('world.insert_resources')

  function select(typePath: string) {
    setSelected(typePath)
    setAdding(false)
  }

  return (
    <div className="flex flex-col gap-6">
    <SearchBar
      label="Search resources"
      placeholder="Search resources…"
      value={search}
      onChange={setSearch}
      // With only one match, Enter opens it, like on Entities.
      onEnter={() => visible.length === 1 && select(visible[0].typePath)}
      shortcut={active}
      className="mx-auto max-w-160"
    />
    <Console
      wideAside
      header={
        <>
          <span className="text-[15px] font-semibold">Resources</span>
          <p className="shrink-0 text-[13px] text-text-secondary">
            {resources.data === undefined
              ? 'Loading…'
              : `${visible.length} of ${sorted.length} in ${Math.round(resources.data.durationMs)}ms`}
          </p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {canAdd && (
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                New resource
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={resources.reload}>
              Refresh
            </Button>
          </div>
        </>
      }
      aside={
        adding && canAdd ? (
          // Adding happens in the inspector, like spawning on the Entities page.
          <div className="flex flex-col gap-3 p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold">New resource</p>
              <Button variant="ghost" size="sm" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
            <AddValueForm
              label="Add resource"
              options={absent.map((typePath) => ({
                typePath,
                shortPath: shortName(registry, typePath),
              }))}
              resolve={(text) =>
                absent.find((path) => path === text || shortName(registry, path) === text)
              }
              template={(typePath) => defaultValue(registry, typePath)}
              onAdd={async (typePath, value) => {
                await insertResource(client, typePath, value)
                select(typePath)
              }}
              onAdded={resources.reload}
              describeError={describeAddError}
            />
          </div>
        ) : selectedResource ? (
          <ResourcePanel
            key={selectedResource.typePath}
            resource={selectedResource}
            connection={connection}
            active={active}
            onSaved={resources.reload}
          />
        ) : (
          <p className="p-5 text-sm text-text-secondary">Select a resource to inspect it.</p>
        )
      }
      stats={[
        { label: 'In the world', value: sorted.length },
        { label: 'Crates', value: groupByCrate(registry, sorted).length },
        {
          label: "Can't be read",
          value: unreadable,
          note: unreadable > 0 ? 'no serde support' : undefined,
          alert: true,
        },
      ]}
    >
      <div className="flex flex-col gap-3 p-4">
        {resources.data !== undefined && visible.length === 0 && (
          <p className="text-sm text-text-secondary">No resources match this search.</p>
        )}
        {groups.map((group) => (
          <CrateSection
            key={group.crate}
            group={group}
            registry={registry}
            search={search}
            selected={selected}
            onSelect={select}
          />
        ))}
      </div>
    </Console>
    </div>
  )
}
