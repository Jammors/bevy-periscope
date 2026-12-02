import { ChevronRight } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { type Connection, longestNameChars } from '@/brp/world'
import { Console, Tag } from '@/components/Console'
import { Highlight } from '@/components/Highlight'
import { Hint } from '@/components/Hint'
import { LoadingText } from '@/components/Loading'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { nameColumnWidth, totalWidth } from '@/lib/columnWidths'
import { useRouteParam } from '@/lib/route'
import { useLoad } from '@/lib/useLoad'
import { type RowAction, useRowNavigation } from '@/lib/useRowNavigation'
import { cn } from '@/lib/utils'
import { listSchedules, loadFlow, SCHEDULE_GRAPH } from '@/map/dataflow'
import { type CrateGroup, groupByCrate, matchesName } from '@/schema/registry'
import { messagesIn, ROLE_LABELS, type TypeRow, typeRows } from '@/schema/typeInfo'
import { TypePanel } from '@/views/TypePanel'

/** The key for a crate's heading row. Type paths never contain a space, so it can't match one. */
function crateKey(crate: string) {
  return `crate ${crate}`
}

/**
 * Every component, resource, event and message type, by crate, and the selected one's page.
 * Bevy's own crates start collapsed, as on Resources.
 */
export function TypesView({ connection, active }: { connection: Connection; active: boolean }) {
  const { client, registry, methods } = connection
  // Every schedule's data flow, which says which types are messages and who uses each type.
  const loadFlows = useCallback(async () => {
    if (!methods.has(SCHEDULE_GRAPH)) return []
    const schedules = await listSchedules(client)
    return Promise.all(schedules.map(async (schedule) => ({ schedule, flow: await loadFlow(client, schedule) })))
  }, [client, methods])
  const flows = useLoad(loadFlows)
  const messages = useMemo(() => messagesIn(flows.data ?? []), [flows.data])

  const [search, setSearch] = useState('')
  const [everything, setEverything] = useState(false)
  const [selected, setSelected] = useRouteParam('types', 'type')
  // Only crates the user has opened or closed. The rest follow `isOpen`'s default.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const rows = useMemo(() => typeRows(registry, messages, everything), [registry, messages, everything])
  // From every row, so searching doesn't resize the column. Names sit indented under their
  // crate, by about five characters.
  const nameChars = useMemo(() => longestNameChars(rows.map(({ name }) => name)) + 5, [rows])
  const visible = rows.filter(({ typePath }) => matchesName(registry, typePath, search))
  const groups = groupByCrate(registry, visible)
  // A type opened from a link or another type's field is found even when the list leaves it out.
  const selectedRow =
    selected === undefined
      ? undefined
      : (rows.find(({ typePath }) => typePath === selected) ??
        typeRows(registry, messages, true).find(({ typePath }) => typePath === selected))

  function isOpen(group: CrateGroup<TypeRow>) {
    return search.trim() !== '' || (expanded[group.crate] ?? !group.engine)
  }

  function setOpen(crate: string, open: boolean) {
    setExpanded((current) => ({ ...current, [crate]: open }))
  }

  // A type opened from elsewhere opens its crate, once.
  const [placed, setPlaced] = useState<string>()
  if (selected !== undefined && selected !== placed) {
    const group = groups.find((candidate) => candidate.items.some(({ typePath }) => typePath === selected))
    if (group) {
      setPlaced(selected)
      if (!isOpen(group)) setOpen(group.crate, true)
    }
  }

  const keys = groups.flatMap((group) => [
    crateKey(group.crate),
    ...(isOpen(group) ? group.items.map(({ typePath }) => typePath) : []),
  ])
  const { body, focusFirst, rowProps } = useRowNavigation({
    keys,
    selected,
    onAction: (key: string, action: RowAction) => {
      const group = groups.find((candidate) => crateKey(candidate.crate) === key)
      if (group) {
        setOpen(group.crate, action === 'open' ? !isOpen(group) : action === 'expand')
        return
      }
      if (action === 'collapse') {
        const parent = groups.find((candidate) => candidate.items.some(({ typePath }) => typePath === key))
        return parent && crateKey(parent.crate)
      }
      setSelected(key)
    },
  })

  const counts = (role: keyof typeof ROLE_LABELS) => rows.filter(({ roles }) => roles.includes(role)).length

  return (
    <div className="flex flex-col gap-6">
      <SearchBar
        label="Search types"
        placeholder="Search types…"
        value={search}
        onChange={setSearch}
        onEnter={() => visible.length === 1 && setSelected(visible[0].typePath)}
        onDown={focusFirst}
        shortcut={active}
        className="mx-auto max-w-160"
      />
      <Console
        wideAside
        // The Name column, then the kind's tag.
        listWidth={totalWidth(nameColumnWidth(nameChars), '7rem')}
        header={
          <>
            <span className="text-[15px] font-semibold">Types</span>
            <p className="shrink-0 text-[13px] text-text-secondary">
              {flows.status === 'loading' ? (
                <LoadingText>Finding messages…</LoadingText>
              ) : (
                `${visible.length} of ${rows.length}`
              )}
            </p>
            <Hint text="Also list types that are only fields of others, such as Vec3">
              <Button
                variant="outline"
                size="sm"
                className="ml-auto"
                aria-pressed={everything}
                onClick={() => setEverything(!everything)}
              >
                {everything ? 'Only components, resources, events and messages' : 'Show every type'}
              </Button>
            </Hint>
          </>
        }
        aside={
          selectedRow ? (
            <TypePanel
              key={selectedRow.typePath}
              connection={connection}
              typePath={selectedRow.typePath}
              roles={selectedRow.roles}
              flows={flows.data}
              onOpenType={setSelected}
            />
          ) : (
            <p className="p-5 text-sm text-text-secondary">Select a type to see what it is and who uses it.</p>
          )
        }
        stats={[
          { label: 'Components', value: counts('component') },
          { label: 'Resources', value: counts('resource') },
          { label: 'Events', value: counts('event') },
          { label: 'Messages', value: flows.data === undefined ? '…' : counts('message') },
        ]}
      >
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead style={{ width: nameColumnWidth(nameChars) }}>Name</TableHead>
              <TableHead className="w-28">
                <span className="sr-only">Kind</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody ref={body}>
            {groups.map((group) => {
              const open = isOpen(group)
              return (
                <CrateRows
                  key={group.crate}
                  group={group}
                  open={open}
                  onToggle={() => setOpen(group.crate, !open)}
                  search={search}
                  selected={selected}
                  onSelect={setSelected}
                  rowProps={rowProps}
                />
              )
            })}
            {visible.length === 0 && (
              <TableRow>
                <TableCell colSpan={2} className="text-text-secondary">
                  No types match this search.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Console>
    </div>
  )
}

type CrateRowsProps = {
  group: CrateGroup<TypeRow>
  open: boolean
  onToggle: () => void
  search: string
  selected: string | undefined
  onSelect: (typePath: string) => void
  rowProps: ReturnType<typeof useRowNavigation>['rowProps']
}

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
        group.items.map((row) => (
          <TableRow
            key={row.typePath}
            {...rowProps(row.typePath)}
            data-state={row.typePath === selected ? 'selected' : undefined}
            className="cursor-pointer"
            onClick={() => onSelect(row.typePath)}
          >
            <TableCell className="truncate pl-8" title={row.typePath}>
              <Highlight text={row.name} search={search} />
            </TableCell>
            <TableCell className="text-right">
              {row.roles.length > 0 && <Tag>{ROLE_LABELS[row.roles[0]].toUpperCase()}</Tag>}
            </TableCell>
          </TableRow>
        ))}
    </>
  )
}
