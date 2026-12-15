import { type KeyboardEvent, useCallback, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  describeAddError,
  findResources,
  insertResource,
  longestNameChars,
  readResource,
  readResourceValues,
  removeResource,
  type Connection,
} from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { ConfirmButton, ConfirmDialog } from '@/components/ConfirmButton'
import { Console, Pill, Tag } from '@/components/Console'
import { CopyButton } from '@/components/CopyButton'
import { TypeButton } from '@/components/TypeButton'
import { EditableValue, EditButton } from '@/components/EditableValue'
import { NameSortHead } from '@/components/EntityTable'
import { Highlight } from '@/components/Highlight'
import { SearchBar } from '@/components/SearchBar'
import { UnreadableValue } from '@/components/UnreadableValue'
import { WatchButton } from '@/components/WatchPanel'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { nameColumnWidth, totalWidth } from '@/lib/columnWidths'
import { useRouteParam } from '@/lib/route'
import { isTyping, useShortcuts } from '@/lib/shortcuts'
import { type NameOrder, sortByName } from '@/lib/sortByName'
import { useCopy } from '@/lib/useCopy'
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
  resolveAmong,
  shortName,
} from '@/schema/registry'
import { LoadingText } from '@/components/Loading'
import { LiveToggle } from '@/components/LiveToggle'
import { useChangeCounts } from '@/lib/recentChanges'
import { LIVE_MS } from '@/lib/useLive'
import { changeClass } from '@/lib/useValueChange'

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
  /** How many times each resource has changed while live, which lights up its row. */
  changes: Map<string, number>
}

/** The key for a crate's heading row. Type paths never contain a space, so it can't match one. */
function crateKey(crate: string) {
  return `crate ${crate}`
}

/** A crate's heading row, then its resources if it's open. */
function CrateRows({ group, open, onToggle, search, selected, onSelect, rowProps, changes }: CrateRowsProps) {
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
            className={cn('cursor-pointer', changeClass(changes.get(resource.typePath) ?? 0))}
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

/** The confirmation for removing a resource, shared by its Remove button and the d key. */
function removePrompt(name: string) {
  return {
    label: `Remove ${name}`,
    title: `Remove ${name}?`,
    description:
      'This removes the resource from the running app. Systems that need it may stop working or panic.',
  }
}

type ResourcePanelProps = {
  resource: ResourceRow
  connection: Connection
  /** Whether the panel is on screen, and so worth keeping live. */
  active: boolean
  editing: boolean
  onEditingChange: (editing: boolean) => void
  onSaved: () => void
  onCopy: () => void
}

/** Follows the selected resource live, by reading only that one, like the entity inspector. */
function ResourcePanel(props: ResourcePanelProps) {
  const { resource, connection, active, onSaved } = props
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
            {readable && methods.has('world.mutate_resources') && (
              <EditButton
                name={name}
                editing={props.editing}
                onClick={() => props.onEditingChange(!props.editing)}
              />
            )}
            <TypeButton typePath={resource.typePath} name={name} />
            {readable && <CopyButton name={name} onCopy={props.onCopy} />}
            {readable && <WatchButton item={item} />}
          </div>
          <p className="font-mono text-xs break-all text-text-tertiary">{resource.typePath}</p>
        </CardHeader>
        <CardContent>
          {/* The list doesn't read values, so this is the first read of this one. */}
          {!readable ? (
            <UnreadableValue registry={registry} typePath={resource.typePath} />
          ) : reading === undefined ? (
            <p className="text-xs text-text-secondary"><LoadingText /></p>
          ) : reading.error !== undefined ? (
            <UnreadableValue registry={registry} typePath={resource.typePath} message={reading.error} />
          ) : (
            <EditableValue
              client={client}
              registry={registry}
              target={{ resource: resource.typePath }}
              typePath={resource.typePath}
              value={reading.value}
              readOnly={!methods.has('world.mutate_resources')}
              onSaved={onSaved}
              editing={props.editing}
            />
          )}
          {methods.has('world.remove_resources') && (
            <ConfirmButton
              {...removePrompt(name)}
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
  // In the URL, so a reload or a link opens the same resource.
  const [selected, setSelected] = useRouteParam('resources', 'resource')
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
  // From every resource, so searching doesn't resize the column. Names sit indented under
  // their crate, by about five characters.
  const nameChars = useMemo(() => longestNameChars(sorted.map(({ name }) => name)) + 5, [sorted])
  const visible = sorted.filter((resource) => matchesName(registry, resource.typePath, search))
  // Live, every readable resource is read again each second, in one query, to light up the
  // rows whose values changed. BRP can't say what changed, so reads are compared.
  const [live, setLive] = useState(true)
  const readable = useMemo(() => sorted.filter((resource) => resource.readable).map(({ typePath }) => typePath), [sorted])
  const changesRunning = active && live && readable.length > 0
  const changes = useChangeCounts({
    read: () => readResourceValues(client, readable),
    running: changesRunning,
    intervalMs: LIVE_MS,
  })
  const groups = groupByCrate(registry, visible)

  /** Engine crates start collapsed, and a search opens any crate with a match. */
  function isOpen(group: CrateGroup<ResourceRow>) {
    return search.trim() !== '' || (expanded[group.crate] ?? !group.engine)
  }

  function setOpen(crate: string, open: boolean) {
    setExpanded((current) => ({ ...current, [crate]: open }))
  }

  // A resource opened from elsewhere, like the palette or a link, opens its crate, once.
  const [placed, setPlaced] = useState<string>()
  if (selected !== undefined && selected !== placed) {
    const group = groups.find((candidate) => candidate.items.some(({ typePath }) => typePath === selected))
    if (group) {
      setPlaced(selected)
      if (!isOpen(group)) {
        setOpen(group.crate, true)
      }
    }
  }

  const keys = groups.flatMap((group) => [
    crateKey(group.crate),
    ...(isOpen(group) ? group.items.map(({ typePath }) => typePath) : []),
  ])
  const { toggle } = useWatchList()
  const copy = useCopy()
  useShortcuts({ r: resources.reload }, active)
  const panel = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  // The resource d asked to remove, while its confirmation is open.
  const [removing, setRemoving] = useState<string>()

  /** p, e and d work the same on a resource's row and in its panel. */
  const resourceKeys: Record<string, (typePath: string) => void> = {
    p: (typePath) => {
      const resource = visible.find((candidate) => candidate.typePath === typePath)
      if (resource?.readable) {
        toggle({ kind: 'resource', resource: resource.typePath, label: resource.name })
      }
    },
    e: (typePath) => {
      const resource = visible.find((candidate) => candidate.typePath === typePath)
      if (resource?.readable && methods.has('world.mutate_resources')) {
        select(typePath)
        setEditing(true)
      }
    },
    d: (typePath) => {
      if (visible.some((candidate) => candidate.typePath === typePath) && methods.has('world.remove_resources')) {
        setRemoving(typePath)
      }
    },
    y: (typePath) => {
      const resource = visible.find((candidate) => candidate.typePath === typePath)
      if (resource?.readable) {
        void copy(resource.name, readResource(client, typePath))
      }
    },
  }

  const { body: tableBody, focusFirst, focusRow, rowProps } = useRowNavigation({
    keys,
    selected,
    rowKeys: resourceKeys,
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
      // Opening the open resource again moves into its panel, like on Entities.
      if (key === selected) {
        panel.current?.focus()
      } else {
        select(key)
      }
    },
  })

  function handlePanelKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (selected === undefined || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) {
      return
    }
    if (event.key === 'h' || event.key === 'ArrowLeft') {
      event.preventDefault()
      focusRow(selected)
    } else if (event.target === event.currentTarget && resourceKeys[event.key]) {
      event.preventDefault()
      resourceKeys[event.key](selected)
    }
  }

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
    if (typePath !== selected) {
      setEditing(false)
    }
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
      // The Name column, then the pin's, which has room for an OPAQUE tag.
      listWidth={totalWidth(nameColumnWidth(nameChars), '5rem')}
      header={
        <>
          <span className="text-[15px] font-semibold">Resources</span>
          <p className="shrink-0 text-[13px] text-text-secondary">
            {resources.data === undefined
              ? <LoadingText />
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
            <LiveToggle live={live} running={changesRunning} onChange={setLive} />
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
              resolve={(text) => resolveAmong(registry, absent, text)}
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
          // Focusable, so l can move here from the table and h back again.
          <div
            ref={panel}
            tabIndex={-1}
            aria-label={`${selectedResource.name} panel`}
            className="outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
            onKeyDown={handlePanelKeys}
          >
            <ResourcePanel
              key={selectedResource.typePath}
              resource={selectedResource}
              connection={connection}
              active={active}
              editing={editing}
              onEditingChange={setEditing}
              onSaved={resources.reload}
              onCopy={() => resourceKeys.y(selectedResource.typePath)}
            />
          </div>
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
            <NameSortHead order={order} chars={nameChars} onOrderChange={setOrder} />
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
              changes={changes}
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
    {/* For d, which asks first, just like the panel's Remove button. */}
    <ConfirmDialog
      {...removePrompt(removing === undefined ? '' : shortName(registry, removing))}
      open={removing !== undefined}
      onOpenChange={(isOpen) => !isOpen && setRemoving(undefined)}
      onConfirm={() => removeResource(client, removing!)}
      onDone={resources.reload}
    />
    </div>
  )
}
