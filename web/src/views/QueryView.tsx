import { useCallback, useState } from 'react'
import { stringifyJson } from '@/brp/json'
import { entityLabel, type Connection, type EntityId, NAME_COMPONENT } from '@/brp/world'
import { Console, Pill } from '@/components/Console'
import { EntityIdHead, NameCellContent, NameSortHead } from '@/components/EntityTable'
import { Pager } from '@/components/Pager'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { NameOrder } from '@/lib/sortByName'
import type { Query } from '@/query/model'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { useQueryResults } from '@/query/useQueryResults'
import { canSerialize, type Registry, shortName } from '@/schema/registry'
import { Inspector } from '@/views/Inspector'
import { QueryBuilder } from '@/views/QueryBuilder'

const MAX_CELL_LENGTH = 60

const LIVE_OPTIONS = [
  { label: 'Live: off', intervalMs: 0 },
  { label: 'Live: 1s', intervalMs: 1000 },
  { label: 'Live: 5s', intervalMs: 5000 },
]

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

/** The query that ran, as chips, so the builder can fold away and leave room for results. */
function QuerySummary({ query, registry }: { query: Query; registry: Registry }) {
  const short = (typePath: string) => shortName(registry, typePath)
  const field = ({ component, path }: { component: string; path: string }) =>
    path ? `${short(component)}.${path}` : short(component)
  const parts = [
    { label: 'Columns', items: query.columns.map(short) },
    { label: 'With', items: query.with.map(short) },
    { label: 'Without', items: query.without.map(short) },
    { label: 'Has', items: query.has.map(short) },
    {
      label: 'Where',
      items: query.filters.map((filter) => `${field(filter)} ${filter.operator} ${filter.value}`),
    },
    {
      label: 'Sorted by',
      items: query.sort ? [`${field(query.sort)} ${query.sort.descending ? '↓' : '↑'}`] : [],
    },
  ].filter(({ items }) => items.length > 0)

  if (parts.length === 0) {
    return <p className="text-sm text-text-secondary">Every entity</p>
  }
  return (
    <dl className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {parts.map(({ label, items }) => (
        <div key={label} className="flex flex-wrap items-center gap-1.5">
          <dt className="text-[13px] text-text-secondary">{label}</dt>
          {items.map((item) => (
            <dd key={item} className="rounded-md bg-accent px-2 py-0.5 font-mono text-xs">
              {item}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  )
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
  const [intervalMs, setIntervalMs] = useState(0)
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

  function runQuery(next: Query) {
    setQuery(next)
    setPage(0)
    setRun((count) => count + 1)
    setEditing(false)
  }

  // Every row has a Name column, so a Name picked as a column would repeat it.
  const columns = query?.columns.filter((typePath) => typePath !== NAME_COMPONENT) ?? []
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
            <QuerySummary query={query} registry={registry} />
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
          header={
            <>
              <span className="text-[15px] font-semibold">Results</span>
              {intervalMs > 0 && active && <Pill live>LIVE</Pill>}
              <p className="flex-1 text-[13px] text-text-secondary">
                {results.total} matches in {Math.round(results.durationMs)}ms
                {loading && ' · Refreshing…'}
              </p>
              {!editing && (
                <Button size="sm" onClick={refresh}>
                  Run query
                </Button>
              )}
              <NativeSelect
                aria-label="Live refresh"
                size="sm"
                value={intervalMs}
                onChange={(event) => setIntervalMs(Number(event.target.value))}
              >
                {LIVE_OPTIONS.map((option) => (
                  <NativeSelectOption key={option.intervalMs} value={option.intervalMs}>
                    {option.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </>
          }
          aside={
            selected === undefined ? (
              <p className="p-5 text-sm text-text-secondary">Select a row to inspect it.</p>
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
                    className={columns.length + query.has.length > 0 ? 'w-56' : undefined}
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
              <TableBody>
                {results.rows.map((row) => (
                  <TableRow
                    key={String(row.entity)}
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
    </div>
  )
}
