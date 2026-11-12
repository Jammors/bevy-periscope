import { useCallback, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import {
  entityLabel,
  type EntityId,
  listEntities,
  NAME_COMPONENT,
  spawnEntity,
  type Connection,
} from '@/brp/world'
import { Console } from '@/components/Console'
import { Pager } from '@/components/Pager'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { paginate } from '@/lib/paginate'
import { type NameOrder, NEXT_ORDER, sortByName } from '@/lib/sortByName'
import { useLoad } from '@/lib/useLoad'
import { ANY_TYPE, useNotifyWorldChange, useRefreshOnChange } from '@/lib/worldChanges'
import { Inspector } from '@/views/Inspector'

const WATCHED_TYPES = [NAME_COMPONENT]
// Room for the Entity heading, even when every ID is short.
const MIN_ID_CHARS = 6

export function Entities({ connection, active }: { connection: Connection; active: boolean }) {
  const { client } = connection
  const load = useCallback(() => listEntities(client), [client])
  const entities = useLoad(load)
  const notifyChange = useNotifyWorldChange()
  useRefreshOnChange(entities.reload, active, WATCHED_TYPES)
  const [requestedPage, setPage] = useState(0)
  const [selected, setSelected] = useState<EntityId>()
  const [search, setSearch] = useState('')
  const [order, setOrder] = useState<NameOrder>('none')
  const sorted = useMemo(() => sortByName(entities.data ?? [], order), [entities.data, order])
  // Sized from every loaded entity, not just this page, so paging and sorting don't move it.
  const idChars = useMemo(
    // A loop, since spreading 100k lengths into Math.max can overflow the stack.
    () =>
      (entities.data ?? []).reduce(
        (longest, { id }) => Math.max(longest, entityLabel(id).length),
        MIN_ID_CHARS,
      ),
    [entities.data],
  )

  if (entities.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {entities.error}
      </p>
    )
  }

  async function spawn() {
    setSelected(await spawnEntity(client, 'New entity'))
    notifyChange(ANY_TYPE)
  }

  const all = entities.data ?? []
  // Names are already loaded for the table, so searching costs the app nothing.
  const needle = search.trim().toLowerCase()
  const matches = needle ? sorted.filter(({ name }) => name?.toLowerCase().includes(needle)) : sorted
  const SortIcon = { none: ArrowUpDown, asc: ArrowUp, desc: ArrowDown }[order]
  const { rows, page, pageCount } = paginate(matches, requestedPage)
  const named = all.filter(({ name }) => name !== undefined).length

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
      shortcut={active}
      className="mx-auto max-w-160"
    />
    <Console
      wideAside
      header={
        <>
          <span className="text-[15px] font-semibold">World</span>
          <p className="flex-1 text-[13px] text-text-secondary">
            {entities.status === 'loading'
              ? 'Loading…'
              : needle
                ? `${matches.length} of ${all.length} entities`
                : `${all.length} entities`}
          </p>
          {connection.methods.has('world.spawn_entity') && (
            <Button variant="outline" size="sm" onClick={spawn}>
              Spawn entity
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={entities.reload}>
            Refresh
          </Button>
        </>
      }
      aside={
        selected === undefined ? (
          <p className="p-5 text-sm text-text-secondary">Select an entity to inspect it.</p>
        ) : (
          <Inspector
            active={active}
            connection={connection}
            entity={selected}
            onDespawned={() => setSelected(undefined)}
          />
        )
      }
      stats={[
        { label: 'Entities', value: all.length },
        { label: 'Named', value: named },
        { label: 'Unnamed', value: all.length - named, note: 'often Bevy internals' },
        { label: 'BRP methods', value: connection.methods.size },
      ]}
    >
      {/* Fixed columns, so a page of short or missing names doesn't move the header. */}
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            {/* Mono like the IDs below, so `ch` measures one ID character. */}
            <TableHead className="font-mono" style={{ width: `calc(${idChars}ch + 1.5rem)` }}>
              <span className="font-sans">Entity</span>
            </TableHead>
            <TableHead
              aria-sort={order === 'none' ? undefined : order === 'asc' ? 'ascending' : 'descending'}
            >
              <button
                type="button"
                aria-label="Sort by name"
                className="group -mx-1.5 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 transition-colors hover:bg-surface-hover hover:text-foreground"
                onClick={() => {
                  setOrder(NEXT_ORDER[order])
                  setPage(0)
                }}
              >
                Name
                <SortIcon
                  className={
                    order === 'none'
                      ? 'size-3.5 opacity-60 group-hover:opacity-100'
                      : 'size-3.5 text-primary'
                  }
                />
              </button>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ id, name }) => (
            <TableRow
              key={String(id)}
              data-state={id === selected ? 'selected' : undefined}
              className="cursor-pointer"
              onClick={() => setSelected(id)}
            >
              <TableCell className="font-mono text-xs">{entityLabel(id)}</TableCell>
              <TableCell className="truncate" title={name}>
                {name ?? <span className="text-text-tertiary">Unnamed</span>}
              </TableCell>
            </TableRow>
          ))}
          {needle && matches.length === 0 && (
            <TableRow>
              <TableCell colSpan={2} className="text-text-secondary">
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
    </div>
  )
}
