import { type FormEvent, useCallback, useMemo, useRef, useState } from 'react'
import { Bookmark, Code, Download, PanelRightClose, PanelRightOpen, Sigma, X } from 'lucide-react'
import {
  despawnEntity,
  entityLabel,
  type Connection,
  type EntityId,
  inspectEntity,
  NAME_COMPONENT,
  parseEntityLabel,
} from '@/brp/world'
import { ConfirmDialog } from '@/components/ConfirmButton'
import { Console } from '@/components/Console'
import { EntityIdHead, NameCellContent, NameSortHead } from '@/components/EntityTable'
import { Hint } from '@/components/Hint'
import { LiveToggle } from '@/components/LiveToggle'
import { Pager } from '@/components/Pager'
import { QueryChips } from '@/components/QueryChips'
import { ValuePreview } from '@/components/ValuePreview'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { idColumnWidth, nameColumnWidth, totalWidth } from '@/lib/columnWidths'
import type { NameOrder } from '@/lib/sortByName'
import { columnsOf, decodeQuery, encodeQuery, type Query } from '@/query/model'
import { despawnPrompt } from '@/lib/prompts'
import { useRouteParam } from '@/lib/route'
import { useSavedQueries } from '@/lib/savedQueries'
import { useCopy, useCopyText } from '@/lib/useCopy'
import { useToast } from '@/lib/toast'
import { download, exportFileName, type ExportFormat, toCsv, toJson } from '@/query/export'
import { byName, listMatches } from '@/query/run'
import { toRust } from '@/query/rust'
import { totals } from '@/query/totals'
import { TotalsDialog, type TotalsState } from '@/components/TotalsDialog'
import { LIVE_MS } from '@/lib/useLive'
import { useChangesBetweenReads } from '@/lib/recentChanges'
import { changeClass } from '@/lib/useValueChange'
import { focusActiveRow, useRowNavigation } from '@/lib/useRowNavigation'
import { useWatchList } from '@/lib/watchList'
import { ANY_TYPE, useNotifyWorldChange, useRefreshOnChange } from '@/lib/worldChanges'
import { useQueryResults } from '@/query/useQueryResults'
import { cn } from '@/lib/utils'
import { shortName } from '@/schema/registry'
import { formatJson } from '@/schema/tree'
import { Inspector } from '@/views/Inspector'
import { QueryBuilder } from '@/views/QueryBuilder'
import { LoadingPanel, LoadingText } from '@/components/Loading'

function hoverText(value: unknown) {
  return value === undefined ? '' : formatJson(value)
}

function name(row: { components: Record<string, unknown> }) {
  const value = row.components[NAME_COMPONENT]
  return typeof value === 'string' ? value : undefined
}

type QueryViewProps = {
  connection: Connection
  /** Live refresh pauses while this is false, so a hidden query can't stall the app. */
  active: boolean
}

/** Names the query being shown, to keep it in the saved list. */
function SaveQuery({ onSave }: { onSave: (name: string) => void }) {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')

  if (!naming) {
    return (
      <Button variant="outline" size="sm" onClick={() => setNaming(true)}>
        <Bookmark />
        Save
      </Button>
    )
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (name.trim() !== '') {
      onSave(name.trim())
      setNaming(false)
      setName('')
    }
  }

  return (
    <form className="flex items-center gap-2" onSubmit={handleSubmit}>
      <Input
        autoFocus
        aria-label="Query name"
        placeholder="Name this query"
        className="h-8 w-48"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && setNaming(false)}
      />
      <Button type="submit" size="sm" disabled={name.trim() === ''}>
        Save
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setNaming(false)}>
        Cancel
      </Button>
    </form>
  )
}

// Hiding the inspector gives the table the whole row. Remembered in this browser.
const INSPECTOR_KEY = 'periscope-query-inspector-open'

function loadInspectorOpen() {
  try {
    return localStorage.getItem(INSPECTOR_KEY) !== 'false'
  } catch {
    return true
  }
}

function saveInspectorOpen(open: boolean) {
  try {
    localStorage.setItem(INSPECTOR_KEY, String(open))
  } catch {
    // Without storage, the inspector shows again next time, which is harmless.
  }
}

export function QueryView({ connection, active }: QueryViewProps) {
  const { client, registry } = connection
  // In the URL, so a reload, Back or a bookmark brings the query back.
  const [encoded, setEncoded] = useRouteParam('query', 'q')
  const query = useMemo(() => (encoded === undefined ? undefined : decodeQuery(encoded)), [encoded])
  const [run, setRun] = useState(0)
  const [requestedPage, setPage] = useState(0)
  const [live, setLive] = useState(false)
  const intervalMs = live ? LIVE_MS : 0
  const [selectedLabel, setSelectedLabel] = useRouteParam('query', 'entity')
  const selected = selectedLabel === undefined ? undefined : parseEntityLabel(selectedLabel)
  const setSelected = (id: EntityId | undefined) =>
    setSelectedLabel(id === undefined ? undefined : entityLabel(id), { replace: id === undefined })
  const [nameOrder, setNameOrder] = useState<NameOrder>('none')
  const [inspectorOpen, setInspectorOpenState] = useState(loadInspectorOpen)
  const setInspectorOpen = (open: boolean) => {
    setInspectorOpenState(open)
    saveInspectorOpen(open)
  }
  // The builder folds into a summary once a query runs, until Edit opens it again.
  const [editing, setEditing] = useState(query === undefined)
  // The query the builder holds. One arriving another way, such as Back or a saved query,
  // starts the builder again from it.
  const [built, setBuilt] = useState(encoded)
  const [builderKey, setBuilderKey] = useState(0)
  if (encoded !== built) {
    setBuilt(encoded)
    setBuilderKey((count) => count + 1)
    setEditing(query === undefined)
    setPage(0)
  }
  const saved = useSavedQueries()
  const savedName = query && saved.nameOf(query)
  const copy = useCopy()
  const copyText = useCopyText()
  const toast = useToast()
  const [exporting, setExporting] = useState(false)
  const [totalsState, setTotalsState] = useState<TotalsState>()
  // Bumped on each opening, so a slow read from an earlier one can't land in a later one.
  const totalsRun = useRef(0)

  /** Totals every match, not just this page, once, like an export. */
  async function showTotals() {
    if (!query) {
      return
    }
    const run = ++totalsRun.current
    setTotalsState({ status: 'loading' })
    try {
      const { rows } = await listMatches(client, registry, query, true)
      if (run === totalsRun.current) {
        setTotalsState({ status: 'ready', matches: rows.length, totals: totals(rows, query, registry) })
      }
    } catch (error) {
      if (run === totalsRun.current) {
        setTotalsState({ status: 'failed', message: `Couldn't read the matches: ${error instanceof Error ? error.message : String(error)}` })
      }
    }
  }

  /** Downloads every match, not just this page, with every column, in the order shown. */
  async function exportResults(format: ExportFormat) {
    if (!query) {
      return
    }
    setExporting(true)
    try {
      const rows = byName((await listMatches(client, registry, query, true)).rows, nameOrder)
      const text = format === 'json' ? toJson(rows, query, registry) : toCsv(rows, query, registry)
      download(exportFileName(savedName, format), text, format)
      toast(`Exported ${rows.length} ${rows.length === 1 ? 'match' : 'matches'} as ${format.toUpperCase()}`)
    } catch (error) {
      toast(`Couldn't export: ${error instanceof Error ? error.message : String(error)}`, { error: true })
    } finally {
      setExporting(false)
    }
  }
  const { results, error, loading } = useQueryResults({
    client,
    registry,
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
  // While Live is on, each refresh is compared with the last, to light up the rows whose
  // values changed. It reads nothing more, since a live query reads the page anyway.
  const rowValues = useMemo(
    () => results && new Map(results.rows.map((row) => [String(row.entity), row.components])),
    [results],
  )
  // Page and sort don't change an entity's values, so only a different query starts again.
  const changes = useChangesBetweenReads(rowValues, active && live, results ? encodeQuery(results.query) : '')

  /** Returns whether there was a page to turn to. */
  function turnPage(direction: 1 | -1) {
    const next = page + direction
    if (next < 0 || next >= pageCount) {
      return false
    }
    setPage(next)
    return true
  }

  // Choosing a row brings a hidden inspector back, since that's where it shows.
  const choose = (entity: EntityId) => {
    if (!inspectorOpen) {
      setInspectorOpen(true)
    }
    setSelected(entity)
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
      if (row.entity === selected && inspectorOpen) {
        focusActiveRow(inspector.current)
      } else {
        choose(row.entity)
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
      y: (key) => {
        const row = findRow(key)
        if (row) {
          const read = inspectEntity(client, row.entity).then(({ components }) => components)
          void copy(name(row) ?? entityLabel(row.entity), read)
        }
      },
      ']': () => (turnPage(1) ? 'first' : undefined),
      '[': () => (turnPage(-1) ? 'first' : undefined),
    },
  })

  function runQuery(next: Query) {
    const text = encodeQuery(next)
    // Already in the builder, so it doesn't need starting again.
    setBuilt(text)
    setEncoded(text)
    setPage(0)
    setRun((count) => count + 1)
    setEditing(false)
  }

  /** Shows a saved query, running it again if it's the one already shown. */
  function openQuery(next: Query) {
    const text = encodeQuery(next)
    if (text === encoded) {
      refresh()
    } else {
      setEncoded(text)
    }
  }

  const columns = query ? columnsOf(query, registry) : []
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
            {query &&
              (savedName ? (
                <span className="inline-flex items-center gap-1.5 text-[13px] text-text-secondary">
                  <Bookmark className="size-3.5 fill-current text-primary" />
                  Saved as {savedName}
                </span>
              ) : (
                <SaveQuery onSave={(name) => saved.save(name, query)} />
              ))}
            {query && (
              <Button variant="outline" size="sm" onClick={() => setEditing(!editing)}>
                {editing ? 'Hide builder' : 'Edit'}
              </Button>
            )}
          </>
        }
      >
        {saved.items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
            <span className="mr-1 text-xs font-medium text-text-tertiary">Saved</span>
            {saved.items.map((item) => (
              <span
                key={item.name}
                className={cn(
                  'inline-flex items-center rounded-full border text-[13px] transition-colors',
                  item.name === savedName ? 'border-primary bg-accent-subtle text-foreground' : 'hover:bg-surface-hover',
                )}
              >
                <Hint text="Run this query">
                  <button
                    type="button"
                    className="flex items-center gap-1.5 py-1 pr-1 pl-2.5"
                    onClick={() => openQuery(item.query)}
                  >
                    <Bookmark className={cn('size-3.5', item.name === savedName && 'fill-current text-primary')} />
                    {item.name}
                  </button>
                </Hint>
                <Hint text="Forget this query">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Forget ${item.name}`}
                    className="mr-1 size-5 rounded-full text-text-tertiary"
                    onClick={() => saved.remove(item.name)}
                  >
                    <X />
                  </Button>
                </Hint>
              </span>
            ))}
          </div>
        )}
        {/* Stays mounted while folded, so the draft survives. */}
        <div hidden={!editing} className="p-5">
          <QueryBuilder key={builderKey} connection={connection} initial={query} onRun={runQuery} />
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

      {query && !results && !error && (
        <LoadingPanel label="Running the query…" className="h-64 rounded-2xl bg-card ring-1 ring-foreground/10" />
      )}

      {query && results && (
        <Console
          // The table is as wide as its columns, up to half the row, and the inspector has
          // the rest. Most queries have a column or two, which shouldn't squeeze the inspector.
          // Hidden, the table has the whole row.
          wideAside={inspectorOpen}
          listWidth={totalWidth(
            idColumnWidth(results.idChars),
            nameColumnWidth(results.nameChars),
            ...columns.map(() => '12rem'),
          )}
          header={
            <>
              <span className="text-[15px] font-semibold">Results</span>
              <p className="flex-1 text-[13px] text-text-secondary">
                {results.total} matches in {Math.round(results.durationMs)}ms
                {loading && (
                  <>
                    {' · '}
                    <LoadingText>Refreshing…</LoadingText>
                  </>
                )}
              </p>
              {!editing && (
                <Button size="sm" onClick={refresh}>
                  Run query
                </Button>
              )}
              {/* Every match, like a query that sorts, so it stalls the app once while it runs. */}
              <div role="group" aria-label="Export" className="flex items-center rounded-md border p-0.5">
                <Download aria-hidden className="mx-1.5 size-3.5 text-text-tertiary" />
                {(['json', 'csv'] as const).map((format) => (
                  <Hint key={format} text={`Download all ${results.total} matches as ${format.toUpperCase()}`}>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={exporting}
                      aria-label={`Export as ${format.toUpperCase()}`}
                      className="font-mono text-[11px] text-text-secondary"
                      onClick={() => exportResults(format)}
                    >
                      {format.toUpperCase()}
                    </Button>
                  </Hint>
                ))}
              </div>
              <Hint text="Copy the matching Bevy Query type">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Copy as Rust"
                  onClick={() => copyText('the query as Rust', toRust(query, registry))}
                >
                  <Code aria-hidden />
                  Rust
                </Button>
              </Hint>
              {/* Every match, like an export, so it stalls the app once while it runs. */}
              <Hint text={columns.length > 0 ? `Total the columns over all ${results.total} matches` : 'Add a component with fields to total them'}>
                <Button variant="outline" size="sm" disabled={columns.length === 0} onClick={showTotals}>
                  <Sigma aria-hidden />
                  Totals
                </Button>
              </Hint>
              <LiveToggle live={live} running={active} onChange={setLive} />
              <Hint text={inspectorOpen ? 'Hide the inspector' : 'Show the inspector'}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
                  className="text-text-secondary"
                  onClick={() => setInspectorOpen(!inspectorOpen)}
                >
                  {inspectorOpen ? <PanelRightClose /> : <PanelRightOpen />}
                </Button>
              </Hint>
            </>
          }
          aside={
            !inspectorOpen ? undefined : selected === undefined ? (
              <p className="p-5 text-sm text-text-secondary">Select a row to inspect it.</p>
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
                    chars={results.nameChars}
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
                </TableRow>
              </TableHeader>
              <TableBody ref={tableBody}>
                {results.rows.map((row) => (
                  <TableRow
                    key={String(row.entity)}
                    {...rowProps(String(row.entity))}
                    data-state={row.entity === selected ? 'selected' : undefined}
                    className={cn('cursor-pointer', changeClass(changes.get(String(row.entity)) ?? 0))}
                    onClick={() => choose(row.entity)}
                  >
                    <TableCell className="font-mono text-xs">{entityLabel(row.entity)}</TableCell>
                    <TableCell className="truncate" title={name(row)}>
                      <NameCellContent name={name(row)} />
                    </TableCell>
                    {columns.map((typePath) => (
                      <TableCell
                        key={typePath}
                        // The whole value, laid out, for a cell too narrow to show it.
                        title={hoverText(row.components[typePath])}
                      >
                        {row.components[typePath] === undefined ? null : (
                          <ValuePreview
                            registry={registry}
                            typePath={typePath}
                            value={row.components[typePath]}
                          />
                        )}
                      </TableCell>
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
      <TotalsDialog
        state={totalsState}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            totalsRun.current++
            setTotalsState(undefined)
          }
        }}
      />
    </div>
  )
}
