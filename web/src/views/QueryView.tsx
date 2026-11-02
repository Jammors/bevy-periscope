import { useState } from 'react'
import { stringifyJson } from '@/brp/json'
import { entityLabel, type Connection, type EntityId } from '@/brp/world'
import { Pager } from '@/components/Pager'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Query } from '@/query/model'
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

  function runQuery(next: Query) {
    setQuery(next)
    setPage(0)
    setRun((count) => count + 1)
  }

  const slowed = results?.pollDelayMs !== undefined && results.pollDelayMs > intervalMs

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <QueryBuilder
            connection={connection}
            intervalMs={intervalMs}
            onIntervalChange={setIntervalMs}
            onRun={runQuery}
          />
        </CardContent>
      </Card>

      {error && (
        <p role="alert" className="text-sm break-all text-destructive">
          {error}
        </p>
      )}

      {query && results && (
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <section className="flex min-w-0 flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              {results.total} matches in {Math.round(results.durationMs)}ms
              {loading && ' · Refreshing…'}
            </p>
            {slowed && (
              <p className="text-sm text-muted-foreground">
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
            <Pager page={results.page} pageCount={results.pageCount} onPageChange={setPage} />
          </section>

          <section className="min-w-0">
            {selected === undefined ? (
              <p className="text-sm text-muted-foreground">Select a row to inspect it.</p>
            ) : (
              <Inspector connection={connection} entity={selected} />
            )}
          </section>
        </div>
      )}
    </div>
  )
}
