import { useCallback, useState } from 'react'
import { stringifyJson } from '@/brp/json'
import { entityLabel, type Connection, type EntityId } from '@/brp/world'
import { Console, Pill } from '@/components/Console'
import { Pager } from '@/components/Pager'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Query } from '@/query/model'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { useQueryResults } from '@/query/useQueryResults'
import { canSerialize, shortName } from '@/schema/registry'
import { Inspector } from '@/views/Inspector'
import { QueryBuilder } from '@/views/QueryBuilder'

const MAX_CELL_LENGTH = 60

function cellText(value: unknown) {
  if (value === undefined) {
    return ''
  }
  const text = typeof value === 'string' ? value : stringifyJson(value)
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
  const [intervalMs, setIntervalMs] = useState(0)
  const [selected, setSelected] = useState<EntityId>()
  const { results, error, loading } = useQueryResults({
    client,
    query,
    page: requestedPage,
    intervalMs: active ? intervalMs : 0,
    run,
  })

  const refresh = useCallback(() => setRun((count) => count + 1), [])
  useRefreshOnChange(refresh, active)

  function runQuery(next: Query) {
    setQuery(next)
    setPage(0)
    setRun((count) => count + 1)
  }

  const slowed = results?.pollDelayMs !== undefined && results.pollDelayMs > intervalMs

  return (
    <div className="flex flex-col gap-4">
      <Console
        overflowVisible
        header={<span className="text-[15px] font-semibold">Build a query</span>}
      >
        <div className="p-5">
          <QueryBuilder
            connection={connection}
            intervalMs={intervalMs}
            onIntervalChange={setIntervalMs}
            onRun={runQuery}
          />
        </div>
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
          <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Entity</TableHead>
                  {query.columns.map((typePath) => (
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
                    {query.columns.map((typePath) => (
                      <TableCell key={typePath} className="font-mono text-xs">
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
