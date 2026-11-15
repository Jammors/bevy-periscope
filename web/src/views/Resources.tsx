import { useCallback, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  describeAddError,
  describeReadError,
  findResources,
  insertResource,
  NO_SERDE,
  removeResource,
  type Connection,
} from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { ConfirmButton } from '@/components/ConfirmButton'
import { Console, Pill, Tag } from '@/components/Console'
import { EditableValue } from '@/components/EditableValue'
import { NameSortHead } from '@/components/EntityTable'
import { Highlight } from '@/components/Highlight'
import { SearchBar } from '@/components/SearchBar'
import { WatchButton } from '@/components/WatchPanel'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useShortcuts } from '@/lib/shortcuts'
import { type NameOrder, sortByName } from '@/lib/sortByName'
import { useLoad } from '@/lib/useLoad'
import { type RowAction, useRowNavigation } from '@/lib/useRowNavigation'
import { useWatchedValues } from '@/lib/useWatchedValues'
import { defaultValue } from '@/schema/edit'
import { cn } from '@/lib/utils'
import { useWatchList, watchKey } from '@/lib/watchList'
import {
  canSerialize,
  type CrateGroup,
  groupByCrate,
  matchesName,
  shortName,
} from '@/schema/registry'

type ResourceRow = { typePath: string; name: string; readable: boolean }

type RowProps = ReturnType<typeof useRowNavigation>['rowProps']

type CrateRowsProps = {
  group: CrateGroup<ResourceRow>
  open: boolean
  onToggle: () => void
  search: string
  selected: string | undefined
  onSelect: (typePath: string) => void
  rowProps: RowProps
}

/** The key for a crate's heading row. Type paths never contain a space, so it can't match one. */
function crateKey(crate: string) {
  return `crate ${crate}`
}

/** A crate's heading row, then its resources if it's open. */
function CrateRows({ group, open, onToggle, search, selected, onSelect, rowProps }: CrateRowsProps) {
  return (
    <>
      <TableRow {...rowProps(crateKey(group.crate))} aria-expanded={open} className="cursor-pointer" onClick={onToggle}>
        <TableCell colSpan={2} className="text-xs font-medium text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
            <span className="font-mono">{group.crate}</span>
            <span className="text-text-tertiary">({group.items.length})</span>
          </span>
        </TableCell>
      </TableRow>
      {open &&
        group.items.map((resource) => (
          <TableRow
            key={resource.typePath}
            {...rowProps(resource.typePath)}
            data-state={resource.typePath === selected ? 'selected' : undefined}
            className="cursor-pointer"
            onClick={() => onSelect(resource.typePath)}
          >
            <TableCell className="truncate pl-8" title={resource.typePath}>
              <Highlight text={resource.name} search={search} />
            </TableCell>
            {/* Pinning watches the resource without selecting the row. */}
            <TableCell className="py-0 text-right" onClick={(event) => event.stopPropagation()}>
              {resource.readable ? (
                <WatchButton item={{ kind: 'resource', resource: resource.typePath, label: resource.name }} />
              ) : (
                <Tag alert>OPAQUE</Tag>
              )}
            </TableCell>
          </TableRow>
        ))}
    </>
  )
}

type ResourcePanelProps = {
  resource: ResourceRow
  connection: Connection
  /** Whether the panel is on screen, and so worth keeping live. */
  active: boolean
  onSaved: () => void
}

/** Follows the selected resource live, by reading only that one, like the entity inspector. */
function ResourcePanel({ resource, connection, active, onSaved }: ResourcePanelProps) {
  const { client, registry, methods } = connection
  const { name, readable } = resource
  const item = { kind: 'resource', resource: resource.typePath, label: name } as const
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
          {/* The list doesn't read values, so this is the first read of this one. */}
          {!readable ? (
            <p className="text-xs text-muted-foreground">{NO_SERDE}</p>
          ) : reading === undefined ? (
            <p className="text-xs text-text-secondary">Loading…</p>
          ) : reading.error !== undefined ? (
            <p className="text-xs break-all text-muted-foreground" title={reading.error}>
              {describeReadError(reading.error)}
            </p>
          ) : (
            <EditableValue
              client={client}
              registry={registry}
              target={{ resource: resource.typePath }}
              typePath={resource.typePath}
              name={name}
              value={reading.value}
              readOnly={!methods.has('world.mutate_resources')}
              onSaved={onSaved}
            />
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
  // Timed, so the header can show how long finding the resources took.
  const load = useCallback(async () => {
    const started = performance.now()
    const loaded = await findResources(client)
    return { ...loaded, durationMs: performance.now() - started }
  }, [client])
  const resources = useLoad(load)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string>()
  const [adding, setAdding] = useState(false)
  // A to Z by default, since the app lists resources in no useful order.
  const [order, setOrder] = useState<NameOrder>('asc')
  // Only crates the user has opened or closed. The rest follow `isOpen`'s default.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const sorted = useMemo(
    () =>
      sortByName(
        (resources.data?.present ?? []).map(
          (typePath): ResourceRow => ({
            typePath,
            name: shortName(registry, typePath),
            readable: canSerialize(registry, typePath),
          }),
        ),
        order,
      ),
    [resources.data, registry, order],
  )
  const visible = sorted.filter((resource) => matchesName(registry, resource.typePath, search))
  const groups = groupByCrate(registry, visible)

  /** Engine crates start collapsed, and a search opens any crate with a match. */
  function isOpen(group: CrateGroup<ResourceRow>) {
    return search.trim() !== '' || (expanded[group.crate] ?? !group.engine)
  }

  function setOpen(crate: string, open: boolean) {
    setExpanded((current) => ({ ...current, [crate]: open }))
  }

  const keys = groups.flatMap((group) => [
    crateKey(group.crate),
    ...(isOpen(group) ? group.items.map(({ typePath }) => typePath) : []),
  ])
  const { toggle } = useWatchList()
  useShortcuts({ r: resources.reload }, active)
  const { body: tableBody, focusFirst, rowProps } = useRowNavigation({
    keys,
    selected,
    rowKeys: {
      p: (key) => {
        const resource = visible.find(({ typePath }) => typePath === key)
        if (resource?.readable) {
          toggle({ kind: 'resource', resource: resource.typePath, label: resource.name })
        }
      },
    },
    onAction: (key: string, action: RowAction) => {
      const group = groups.find((candidate) => crateKey(candidate.crate) === key)
      if (group) {
        setOpen(group.crate, action === 'open' ? !isOpen(group) : action === 'expand')
        return
      }
      if (action === 'collapse') {
        // Back up to the resource's crate, like closing a folder in a file tree.
        const parent = groups.find((candidate) => candidate.items.some(({ typePath }) => typePath === key))
        return parent && crateKey(parent.crate)
      }
      select(key)
    },
  })

  if (resources.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {resources.error}
      </p>
    )
  }

  const absent = resources.data?.absent ?? []
  const unreadable = sorted.filter((resource) => !resource.readable).length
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
      onDown={focusFirst}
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
      {/* Fixed columns, so expanding a crate of long names doesn't move the header. */}
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <NameSortHead order={order} onOrderChange={setOrder} />
            {/* Wide enough for the OPAQUE tag that replaces the pin. */}
            <TableHead className="w-20">
              <span className="sr-only">Watch</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody ref={tableBody}>
          {groups.map((group) => (
            <CrateRows
              key={group.crate}
              group={group}
              open={isOpen(group)}
              onToggle={() => setOpen(group.crate, !isOpen(group))}
              search={search}
              selected={selected}
              onSelect={select}
              rowProps={rowProps}
            />
          ))}
          {resources.data !== undefined && visible.length === 0 && (
            <TableRow>
              <TableCell colSpan={2} className="text-text-secondary">
                No resources match this search.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Console>
    </div>
  )
}
