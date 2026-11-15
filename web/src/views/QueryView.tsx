import { useCallback, useRef, useState } from 'react'
import { stringifyJson } from '@/brp/json'
import {
  despawnEntity,
  entityLabel,
  type Connection,
  type EntityId,
  NAME_COMPONENT,
} from '@/brp/world'
import { ConfirmDialog } from '@/components/ConfirmButton'
import { Console } from '@/components/Console'
import { EntityIdHead, NameCellContent, NameSortHead } from '@/components/EntityTable'
import { LiveToggle } from '@/components/LiveToggle'
import { Pager } from '@/components/Pager'
import { QueryChips } from '@/components/QueryChips'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { NameOrder } from '@/lib/sortByName'
import type { Query } from '@/query/model'
import { despawnPrompt } from '@/lib/prompts'
import { LIVE_MS } from '@/lib/useLive'
import { focusActiveRow, useRowNavigation } from '@/lib/useRowNavigation'
import { useWatchList } from '@/lib/watchList'
import { ANY_TYPE, useNotifyWorldChange, useRefreshOnChange } from '@/lib/worldChanges'
import { useQueryResults } from '@/query/useQueryResults'
import { canSerialize, shortName } from '@/schema/registry'
import { Inspector } from '@/views/Inspector'
import { QueryBuilder } from '@/views/QueryBuilder'

const MAX_CELL_LENGTH = 60


function fullText(value: unknown) {
  if (value === undefined) {
    return ''
  }
  return typeof value === 'string' ? value : stringifyJson(value)
}

function name(row: { components: Record<string, unknown> }) {
  const value = row.components[NAME_COMPONENT]
  return typeof value === 'string' ? value : undefined
}

function cellText(value: unknown) {
  const text = fullText(value)
  return text.length > MAX_CELL_LENGTH ? `${text.slice(0, MAX_CELL_LENGTH)}…` : text
}

type QueryViewProps = {
  connection: Connection
  /** Live refresh pauses while this is false, so a hidden query can't stall the app. */
  active: boolean
}

export function QueryView({ connection, active }: QueryViewProps) {
  const { client, registry } = connection
  const [query, setQuery] = useState<Query>()
  const [run, setRun] = useState(0)
  const [requestedPage, setPage] = useState(0)
  const [live, setLive] = useState(false)
  const intervalMs = live ? LIVE_MS : 0
  const [selected, setSelected] = useState<EntityId>()
  const [nameOrder, setNameOrder] = useState<NameOrder>('none')
  // The builder folds into a summary once a query runs, until Edit opens it again.
  const [editing, setEditing] = useState(true)
  const { results, error, loading } = useQueryResults({
    client,
    query,
    page: requestedPage,
    nameOrder,
    intervalMs: active ? intervalMs : 0,
    run,
  })

  const refresh = useCallback(() => setRun((count) => count + 1), [])
  useRefreshOnChange(refresh, active)
  const notifyChange = useNotifyWorldChange()
  const { toggle } = useWatchList()
  const inspector = useRef<HTMLDivElement>(null)
  // The entity d asked to despawn, while its confirmation is open.
  const [despawning, setDespawning] = useState<EntityId>()
  const rows = results?.rows ?? []
  const page = results?.page ?? 0
  const pageCount = results?.pageCount ?? 1

  /** Returns whether there was a page to turn to. */
  function turnPage(direction: 1 | -1) {
    const next = page + direction
    if (next < 0 || next >= pageCount) {
      return false
    }
    setPage(next)
    return true
  }

  const findRow = (key: string) => rows.find(({ entity }) => String(entity) === key)
  // The same keys as the Entities table.
  const { body: tableBody, focusRow, rowProps } = useRowNavigation({
    keys: rows.map(({ entity }) => String(entity)),
    selected: selected === undefined ? undefined : String(selected),
    onAction: (key, action) => {
      const row = findRow(key)
      if (!row || action === 'collapse') {
        return
      }
      if (row.entity === selected) {
        focusActiveRow(inspector.current)
      } else {
        setSelected(row.entity)
      }
    },
    onEdge: turnPage,
    rowKeys: {
      p: (key) => {
        const row = findRow(key)
        if (row) {
          toggle({ kind: 'entity', entity: row.entity, label: name(row) ?? entityLabel(row.entity) })
        }
      },
      d: (key) => {
        const row = findRow(key)
        if (row && connection.methods.has('world.despawn_entity')) {
          setDespawning(row.entity)
        }
      },
      ']': () => (turnPage(1) ? 'first' : undefined),
      '[': () => (turnPage(-1) ? 'first' : undefined),
    },
  })

  function runQuery(next: Query) {
    setQuery(next)
    setPage(0)
    setRun((count) => count + 1)
    setEditing(false)
  }

  // Every row has a Name column, so a Name picked as a column would repeat it.
  const columns = query?.columns.filter((typePath) => typePath !== NAME_COMPONENT) ?? []
  // A narrow table, like on Entities, gives the inspector the room. More values need the width.
  const narrow = columns.length + (query?.has.length ?? 0) <= 1
  const slowed = results?.pollDelayMs !== undefined && results.pollDelayMs > intervalMs

  return (
    <div className="flex flex-col gap-4">
      <Console
        overflowVisible
        header={
          <>
            <span className="flex-1 text-[15px] font-semibold">
              {editing ? 'Build a query' : 'Query'}
            </span>
            {query && (
              <Button variant="outline" size="sm" onClick={() => setEditing(!editing)}>
                {editing ? 'Hide builder' : 'Edit'}
              </Button>
            )}
          </>
        }
      >
        {/* Stays mounted while folded, so the draft survives. */}
        <div hidden={!editing} className="p-5">
          <QueryBuilder connection={connection} onRun={runQuery} />
        </div>
        {!editing && query && (
          <div className="px-5 py-4">
            <QueryChips query={query} registry={registry} />
          </div>
        )}
      </Console>

      {error && (
        <p role="alert" className="text-sm break-all text-destructive">
          {error}
        </p>
      )}

      {query && results && (
        <Console
          wideAside={narrow}
          header={
            <>
              <span className="text-[15px] font-semibold">Results</span>
              <p className="flex-1 text-[13px] text-text-secondary">
                {results.total} matches in {Math.round(results.durationMs)}ms
                {loading && ' · Refreshing…'}
              </p>
              {!editing && (
                <Button size="sm" onClick={refresh}>
                  Run query
                </Button>
              )}
              <LiveToggle live={live} running={active} onChange={setLive} />
            </>
          }
          aside={
            selected === undefined ? (
              <p className="p-5 text-sm text-text-secondary">Select a row to inspect it.</p>
            ) : (
              <div ref={inspector}>
                <Inspector
                  active={active}
                  connection={connection}
                  entity={selected}
                  onDespawned={() => setSelected(undefined)}
                  onBack={() => focusRow(String(selected))}
                />
              </div>
            )
          }
          stats={[
            { label: 'Matches', value: results.total },
            { label: 'Query time', value: `${Math.round(results.durationMs)}ms` },
            {
              label: 'Live refresh',
              value:
                results.pollDelayMs === undefined
                  ? 'Off'
                  : `${(results.pollDelayMs / 1000).toFixed(1)}s`,
              note: slowed ? 'slowed to protect the app' : undefined,
              alert: true,
            },
          ]}
        >
          {slowed && (
            <p className="m-4 rounded-md bg-warning-subtle p-3 text-[13px] text-foreground">
              Refreshing every {(results.pollDelayMs! / 1000).toFixed(1)}s, because this query
              stalls the app while it runs.
            </p>
          )}
          {/* Fixed columns, so values on one page can't resize them, like on Entities. */}
          <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <EntityIdHead chars={results.idChars} />
                  <NameSortHead
                    order={nameOrder}
                    // With other columns beside it, a name gets room for about six words.
                    className={narrow ? undefined : 'w-56'}
                    onOrderChange={(next) => {
                      setNameOrder(next)
                      setPage(0)
                    }}
                  />
                  {columns.map((typePath) => (
                    <TableHead key={typePath} title={typePath}>
                      {shortName(registry, typePath)}
                    </TableHead>
                  ))}
                  {query.has.map((typePath) => (
                    <TableHead key={typePath} title={typePath}>
                      Has {shortName(registry, typePath)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody ref={tableBody}>
                {results.rows.map((row) => (
                  <TableRow
                    key={String(row.entity)}
                    {...rowProps(String(row.entity))}
                    data-state={row.entity === selected ? 'selected' : undefined}
                    className="cursor-pointer"
                    onClick={() => setSelected(row.entity)}
                  >
                    <TableCell className="font-mono text-xs">{entityLabel(row.entity)}</TableCell>
                    <TableCell className="truncate" title={name(row)}>
                      <NameCellContent name={name(row)} />
                    </TableCell>
                    {columns.map((typePath) => (
                      <TableCell
                        key={typePath}
                        className="truncate font-mono text-xs"
                        title={fullText(row.components[typePath])}
                      >
                        {row.components[typePath] === undefined &&
                        !canSerialize(registry, typePath) ? (
                          <span className="font-sans text-muted-foreground">Can't be read</span>
                        ) : (
                          cellText(row.components[typePath])
                        )}
                      </TableCell>
                    ))}
                    {query.has.map((typePath) => (
                      <TableCell key={typePath}>{row.has?.[typePath] ? 'Yes' : 'No'}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          <div className="p-3">
  <Pager page={results.page} pageCount={results.pageCount} onPageChange={setPage} />
          </div>
        </Console>
      )}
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
