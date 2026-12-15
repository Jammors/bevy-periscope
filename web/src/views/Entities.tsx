import { useCallback, useMemo, useRef, useState } from 'react'
import {
  entityLabel,
  longestIdChars,
  longestNameChars,
  type EntityId,
  type EntitySummary,
  listEntities,
  NAME_COMPONENT,
  despawnEntity,
  inspectEntity,
  parseEntityLabel,
  readEntityValues,
  spawnEntity,
  type Connection,
} from '@/brp/world'
import { useChangeCounts } from '@/lib/recentChanges'
import { changeClass } from '@/lib/useValueChange'
import { canSerialize, componentTypes } from '@/schema/registry'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '@/components/ConfirmButton'
import { Console, Tag } from '@/components/Console'
import { Hint } from '@/components/Hint'
import { Segmented } from '@/components/Segmented'
import { LiveToggle } from '@/components/LiveToggle'
import { EntityIdHead, NameCellContent, NameSortHead } from '@/components/EntityTable'
import { Pager } from '@/components/Pager'
import { SearchBar } from '@/components/SearchBar'
import { SpawnFromJson } from '@/components/SpawnFromJson'
import { WatchButton } from '@/components/WatchPanel'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { idColumnWidth, nameColumnWidth, totalWidth } from '@/lib/columnWidths'
import { PAGE_SIZE, paginate } from '@/lib/paginate'
import { despawnPrompt } from '@/lib/prompts'
import { useRouteParam } from '@/lib/route'
import { useShortcuts } from '@/lib/shortcuts'
import { useToast } from '@/lib/toast'
import { type NameOrder, sortByName } from '@/lib/sortByName'
import { LIVE_MS, useLive } from '@/lib/useLive'
import { useCopy } from '@/lib/useCopy'
import { useLoad } from '@/lib/useLoad'
import { focusActiveRow, useRowNavigation } from '@/lib/useRowNavigation'
import { useWatchList } from '@/lib/watchList'
import { ANY_TYPE, useNotifyWorldChange, useRefreshOnChange } from '@/lib/worldChanges'
import { Inspector } from '@/views/Inspector'
import { LoadingPanel, LoadingText } from '@/components/Loading'

const WATCHED_TYPES = [NAME_COMPONENT]

/** Which entities the table shows: the app's own, or Bevy's resources, systems and observers. */
type Owner = 'yours' | 'bevy'

// The room an ENGINE_TAGS label and its margin take, in name characters.
const TAG_CHARS = 10

const ENGINE_TAGS = {
  resource: { label: 'RESOURCE', title: "Holds one of the app's resources. Change it on the Resources tab." },
  hidden: { label: 'INTERNAL', title: 'Has no component BRP can see, such as a one-shot system or an observer.' },
}

export function Entities({ connection, active }: { connection: Connection; active: boolean }) {
  const { client, registry } = connection
  // Timed, so live refresh can slow down on a world that is slow to list.
  // A large world is listed as its parts arrive, with `complete` false until the last.
  const load = useCallback(
    async (report: (partial: { rows: EntitySummary[]; durationMs: number; complete: boolean }) => void) => {
      const started = performance.now()
      const rows = await listEntities(client, registry, (partial) =>
        report({ rows: partial, durationMs: performance.now() - started, complete: false }),
      )
      return { rows, durationMs: performance.now() - started, complete: true }
    },
    [client, registry],
  )
  const entities = useLoad(load)
  const list = entities.data?.rows
  const live = useLive({
    count: list?.length ?? 0,
    loadMs: entities.data?.durationMs,
    running: active && entities.status === 'ready',
    onTick: entities.reload,
    initialMs: 0,
  })
  const notifyChange = useNotifyWorldChange()
  useRefreshOnChange(entities.reload, active, WATCHED_TYPES)
  const [requestedPage, setPage] = useState(0)
  // In the URL, so a reload or a link opens the same entity.
  const [selectedLabel, setSelectedLabel] = useRouteParam('entities', 'entity')
  const selected = selectedLabel === undefined ? undefined : parseEntityLabel(selectedLabel)
  // Opening an entity is a step Back can undo. Closing one, as on despawn, isn't.
  const setSelected = (id: EntityId | undefined) =>
    setSelectedLabel(id === undefined ? undefined : entityLabel(id), { replace: id === undefined })
  const [search, setSearch] = useState('')
  const [order, setOrder] = useState<NameOrder>('none')
  // Your own entities by default, since Bevy's are rarely what you came to look at.
  const [bevy, setBevy] = useRouteParam('entities', 'bevy')
  const owner: Owner = bevy === undefined ? 'yours' : 'bevy'
  const shown = useMemo(
    () => (list ?? []).filter(({ engine }) => (owner === 'bevy') === (engine !== undefined)),
    [list, owner],
  )
  const sorted = useMemo(() => sortByName(shown, order), [shown, order])
  // Sized from every loaded entity, not just this page, so paging and sorting don't move it.
  const idChars = useMemo(
    () => longestIdChars((list ?? []).map(({ id }) => id)),
    [list],
  )
  // From every entity on the list, not just this page, for the same reason. Bevy's entities
  // all carry a tag before the name, which needs about as much room as ten more characters.
  const nameChars = useMemo(
    () => longestNameChars(shown.map(({ name }) => name)) + (owner === 'bevy' ? TAG_CHARS : 0),
    [shown, owner],
  )
  // Worked out before any early return, since the row keys feed a hook. Names are already
  // loaded for the table, so searching costs the app nothing.
  const needle = search.trim().toLowerCase()
  const matches = needle ? sorted.filter(({ name }) => name?.toLowerCase().includes(needle)) : sorted
  // An entity opened from elsewhere, like the palette or a link, brings its page into view,
  // once the list has it. Turning the page afterwards leaves it be.
  const [placed, setPlaced] = useState<string>()
  if (selectedLabel !== undefined && selectedLabel !== placed) {
    const index = matches.findIndex(({ id }) => id === selected)
    if (index !== -1) {
      setPlaced(selectedLabel)
      setPage(Math.floor(index / PAGE_SIZE))
    }
  }
  const { rows, page, pageCount } = paginate(matches, requestedPage)
  // While Live is on, the entities on this page are read again each tick to light up the rows
  // whose components changed. Only this page: comparing the whole world would mean reading
  // every value of every entity each second. BRP can't say what changed, so reads are compared.
  const readableTypes = useMemo(
    () => componentTypes(registry).filter(({ typePath }) => canSerialize(registry, typePath)).map(({ typePath }) => typePath),
    [registry],
  )
  const changes = useChangeCounts({
    read: () => readEntityValues(client, rows.map(({ id }) => id), readableTypes),
    running: active && live.intervalMs > 0 && rows.length > 0,
    intervalMs: live.intervalMs,
  })
  const { toggle } = useWatchList()
  const copy = useCopy()
  const toast = useToast()
  function showOwner(next: Owner) {
    setBevy(next === 'bevy' ? '1' : undefined, { replace: true })
    setPage(0)
  }
  useShortcuts({ r: entities.reload, b: () => showOwner(owner === 'bevy' ? 'yours' : 'bevy') }, active)
  const inspector = useRef<HTMLDivElement>(null)
  // The entity d asked to despawn, while its confirmation is open.
  const [despawning, setDespawning] = useState<EntityId>()
  // Spawning from JSON takes the inspector's place until it spawns or is cancelled.
  const [pasting, setPasting] = useState(false)

  function open(id: EntityId) {
    setPasting(false)
    setSelected(id)
  }

  /** Returns whether there was a page to turn to. */
  function turnPage(direction: 1 | -1) {
    const next = page + direction
    if (next < 0 || next >= pageCount) {
      return false
    }
    setPage(next)
    return true
  }

  const { body: tableBody, focusFirst, focusRow, rowProps } = useRowNavigation({
    keys: rows.map(({ id }) => String(id)),
    selected: selected === undefined ? undefined : String(selected),
    // Rows have nothing to expand or collapse, so l and → open them too, and again to
    // move into the inspector.
    onAction: (key, action) => {
      const row = rows.find(({ id }) => String(id) === key)
      if (!row || action === 'collapse') {
        return
      }
      if (row.id === selected && !pasting) {
        focusActiveRow(inspector.current)
      } else {
        open(row.id)
      }
    },
    // Moving past either end of a page turns it.
    onEdge: turnPage,
    rowKeys: {
      p: (key) => {
        const row = rows.find(({ id }) => String(id) === key)
        if (row) {
          toggle({ kind: 'entity', entity: row.id, label: row.name ?? entityLabel(row.id) })
        }
      },
      d: (key) => {
        const row = rows.find(({ id }) => String(id) === key)
        if (row && connection.methods.has('world.despawn_entity')) {
          setDespawning(row.id)
        }
      },
      y: (key) => {
        const row = rows.find(({ id }) => String(id) === key)
        if (row) {
          const read = inspectEntity(client, row.id).then(({ components }) => components)
          void copy(row.name ?? entityLabel(row.id), read)
        }
      },
      ']': () => (turnPage(1) ? 'first' : undefined),
      '[': () => (turnPage(-1) ? 'first' : undefined),
    },
  })

  if (entities.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {entities.error}
      </p>
    )
  }

  async function spawn() {
    try {
      open(await spawnEntity(client, 'New entity'))
      notifyChange(ANY_TYPE)
    } catch (error) {
      toast(`Couldn't spawn: ${error instanceof Error ? error.message : String(error)}`, { error: true })
    }
  }

  const all = list ?? []
  const count = needle ? `${matches.length} of ${shown.length}` : shown.length
  const yours = all.filter(({ engine }) => engine === undefined)
  const named = yours.filter(({ name }) => name !== undefined).length

  return (
    <div className="flex flex-col gap-6">
    <SearchBar
      label="Search entities by name"
      placeholder="Search entities by name…"
      value={search}
      onChange={(next) => {
        setSearch(next)
        setPage(0)
      }}
      // With only one match, Enter opens it, so a search can go straight to the inspector.
      onEnter={() => matches.length === 1 && open(matches[0].id)}
      onDown={focusFirst}
      shortcut={active}
      className="mx-auto max-w-160"
    />
    <Console
      wideAside
      // The Entity and Name columns, then the pin's.
      listWidth={totalWidth(idColumnWidth(idChars), nameColumnWidth(nameChars), '3rem')}
      header={
        <>
          <span className="text-[15px] font-semibold">World</span>
          {/* b switches between them too. */}
          <Segmented
            label="Whose entities"
            value={owner}
            options={(['yours', 'bevy'] as const).map((value) => ({
              value,
              label: (
                <>
                  {value === 'yours' ? 'Yours' : 'Bevy'}
                  <span className="font-mono text-[11px] text-text-tertiary">
                    {value === 'yours' ? yours.length : all.length - yours.length}
                  </span>
                </>
              ),
            }))}
            onChange={showOwner}
          />
          <p className="flex-1 text-[13px] text-text-secondary">
            {entities.data === undefined
              ? <LoadingText />
              : !entities.data.complete
                ? <LoadingText>{count} entities so far…</LoadingText>
                : `${count} entities in ${Math.round(entities.data.durationMs)}ms`}
          </p>
          {connection.methods.has('world.spawn_entity') && (
            <>
              <Button variant="outline" size="sm" onClick={spawn}>
                Spawn entity
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPasting(true)}>
                Spawn from JSON
              </Button>
            </>
          )}
          <LiveToggle
            live={live.intervalMs > 0}
            running={active}
            onChange={(on) => live.choose(on ? LIVE_MS : 0)}
          />
          <Button variant="outline" size="sm" onClick={entities.reload}>
            Refresh
          </Button>
        </>
      }
      aside={
        pasting ? (
          <SpawnFromJson
            connection={connection}
            onSpawned={(entity) => {
              notifyChange(ANY_TYPE)
              open(entity)
            }}
            onCancel={() => setPasting(false)}
          />
        ) : selected === undefined ? (
          <p className="p-5 text-sm text-text-secondary">Select an entity to inspect it.</p>
        ) : (
          <div ref={inspector}>
            <Inspector
              active={active}
              connection={connection}
              entity={selected}
              onDespawned={() => setSelected(undefined)}
              onDuplicated={setSelected}
              onBack={() => focusRow(String(selected))}
            />
          </div>
        )
      }
      stats={[
        { label: 'Yours', value: yours.length },
        { label: 'Named', value: named },
        { label: 'Unnamed', value: yours.length - named },
        { label: "Bevy's", value: all.length - yours.length, note: 'resources, systems, observers' },
        { label: 'BRP methods', value: connection.methods.size },
      ]}
    >
      {/* Fixed columns, so a page of short or missing names doesn't move the header. */}
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <EntityIdHead chars={idChars} />
            <NameSortHead
              order={order}
              chars={nameChars}
              onOrderChange={(next) => {
                setOrder(next)
                setPage(0)
              }}
            />
            <TableHead className="w-12">
              <span className="sr-only">Watch</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody ref={tableBody}>
          {list === undefined && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={3} className="p-0">
                <LoadingPanel label="Listing entities…" className="h-80" />
              </TableCell>
            </TableRow>
          )}
          {rows.map(({ id, name, engine }) => (
            <TableRow
              key={String(id)}
              {...rowProps(String(id))}
              data-state={id === selected ? 'selected' : undefined}
              className={cn('cursor-pointer', changeClass(changes.get(String(id)) ?? 0))}
              onClick={() => open(id)}
            >
              <TableCell className="font-mono text-xs">{entityLabel(id)}</TableCell>
              <TableCell className="truncate" title={name}>
                {engine && (
                  <Hint text={ENGINE_TAGS[engine].title}>
                    <span className="mr-2 inline-flex">
                      <Tag>{ENGINE_TAGS[engine].label}</Tag>
                    </span>
                  </Hint>
                )}
                <NameCellContent name={name} search={search} />
              </TableCell>
              {/* Pinning watches the whole entity, without selecting the row. */}
              <TableCell className="py-0 text-right" onClick={(event) => event.stopPropagation()}>
                <WatchButton item={{ kind: 'entity', entity: id, label: name ?? entityLabel(id) }} />
              </TableCell>
            </TableRow>
          ))}
          {/* Only once the whole list is in, since a partial one may not have reached the match yet. */}
          {needle && entities.data?.complete && matches.length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="text-text-secondary">
                No entity names contain “{search.trim()}”.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <div className="p-3">
        <Pager page={page} pageCount={pageCount} onPageChange={setPage} />
      </div>
    </Console>
    {/* For d, which asks first, just like the inspector's Despawn button. */}
    <ConfirmDialog
      {...despawnPrompt(despawning ?? 0)}
      open={despawning !== undefined}
      onOpenChange={(isOpen) => !isOpen && setDespawning(undefined)}
      onConfirm={() => despawnEntity(client, despawning!)}
      onDone={() => {
        if (despawning === selected) {
          setSelected(undefined)
        }
        notifyChange(ANY_TYPE)
      }}
    />
    </div>
  )
}
