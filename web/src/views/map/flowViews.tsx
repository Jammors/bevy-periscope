import { type ReactNode, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react'
import { Tag } from '@/components/Console'
import { Hint } from '@/components/Hint'
import { middleTruncate } from '@/hierarchy/tree'
import type { Flow, FlowSystem, FlowType } from '@/map/dataflow'
import { systemLabel } from '@/map/dataflow'
import {
  accessCounts,
  type FlowFocus,
  focusColumns,
  groupSystems,
  moduleLabel,
  moduleOf,
  railSections,
  startingPoints,
  type SystemGroup,
} from '@/map/flowLayout'
import { textWidth, useFontsLoaded } from '@/lib/textWidth'
import { cn } from '@/lib/utils'

const ROW = 44
const MIN_NODE_WIDTH = 200
// Room for the lines between columns.
const GAP = 100
const NODE_HEIGHT = 36
// With more systems than this, module groups start folded.
const FOLD_SYSTEMS_AT = 20
// Longer names are cut in the middle, keeping both ends, and show in full on hover.
const MAX_NAME_CHARS = 60

// The fonts the nodes draw their names in, to measure them.
const SYSTEM_FONT = '12px "Geist Mono Variable"'
const TYPE_FONT = '13px "Geist Variable"'
const MODULE_FONT = '500 12px "Geist Variable"'
// What sits beside a name in a node: 16px of padding, 8px gaps, and the W/R counts, about 40px.
const COUNTS = 48
const SYSTEM_EXTRA = 16 + COUNTS
// A system with exclusive access also has an ALL tag.
const BROAD_EXTRA = 48
// A type's kind tag, and its warning when systems contend for it.
const TYPE_EXTRA = 16 + 48 + COUNTS
const CONTENDED_EXTRA = 20
// The chevron and the count of systems.
const GROUP_EXTRA = 16 + 20 + 72

/** A name to show, cut in the middle if it's very long. */
function fitName(name: string) {
  return middleTruncate(name, MAX_NAME_CHARS)
}

/** What the views share: the focus to highlight, and how to change it. */
export type FlowViewProps = {
  flow: Flow
  /** Hovered, or else selected. Everything not connected to it fades. */
  focus?: FlowFocus
  selected?: FlowFocus
  /** The systems and types connected to the focus. */
  related?: { systems: Set<string>; types: Set<string> }
  conflicts: Map<string, number>
  typeLabel: (name: string) => string
  onHover: (focus: FlowFocus | undefined) => void
  onSelect: (focus: FlowFocus) => void
}

type Edge = {
  key: string
  /** The column the line leaves from, to the one after it. */
  column: number
  from: number
  to: number
  writes: boolean
  /** How many systems a folded group's line stands for. */
  count?: number
  faded: boolean
}

/** A node in a column, with the width it needs. Gaps in a column are null. */
type Cell = { node: ReactNode; width: number } | null

/** Columns of nodes under their titles, each as wide as its widest node, joined by curves. */
function Columns({ titles, columns, edges }: { titles: string[]; columns: Cell[][]; edges: Edge[] }) {
  const widths = columns.map((column) => Math.max(MIN_NODE_WIDTH, ...column.map((cell) => cell?.width ?? 0)))
  const xs = widths.map((_, c) => widths.slice(0, c).reduce((sum, width) => sum + width + GAP, 0))
  const rows = Math.max(1, ...columns.map((column) => column.length))
  const width = xs.at(-1)! + widths.at(-1)!
  const curve = ({ column, from, to }: Edge) => {
    const startX = xs[column] + widths[column]
    const endX = xs[column + 1]
    const startY = from * ROW + NODE_HEIGHT / 2
    const endY = to * ROW + NODE_HEIGHT / 2
    const middle = (startX + endX) / 2
    return `M${startX} ${startY}C${middle} ${startY} ${middle} ${endY} ${endX} ${endY}`
  }
  // Faded lines go first, so the highlighted ones draw over them.
  const sorted = edges.toSorted((a, b) => Number(b.faded) - Number(a.faded))
  return (
    <div className="flex flex-col gap-2">
      <div className="flex text-xs font-medium text-text-secondary">
        {titles.map((title, c) => (
          <span key={title} style={{ width: widths[c], marginLeft: c === 0 ? 0 : GAP }}>
            {title}
          </span>
        ))}
      </div>
      <div className="relative" style={{ width, height: rows * ROW }}>
        <svg aria-hidden="true" width={width} height={rows * ROW} className="absolute inset-0" fill="none">
          {sorted.map((edge) => (
            <g key={edge.key} opacity={edge.faded ? 0.08 : 1}>
              <path
                d={curve(edge)}
                stroke={edge.writes ? 'var(--ps-warning)' : 'var(--ps-info)'}
                strokeDasharray={edge.writes ? undefined : '4 3'}
                // A folded group's line thickens with the systems it stands for.
                strokeWidth={(edge.writes ? 1.5 : 1) + Math.log2(edge.count ?? 1)}
              />
              {edge.count !== undefined && edge.count > 1 && !edge.faded && (
                <text
                  x={edge.writes ? xs[edge.column + 1] - 6 : xs[edge.column] + widths[edge.column] + 6}
                  y={(edge.writes ? edge.to : edge.from) * ROW + NODE_HEIGHT / 2 - 4}
                  textAnchor={edge.writes ? 'end' : 'start'}
                  className="fill-text-secondary font-mono text-[10px]"
                >
                  ×{edge.count}
                </text>
              )}
            </g>
          ))}
        </svg>
        {columns.map((column, c) =>
          column.map(
            (cell, row) =>
              cell && (
                <div
                  key={`${c}:${row}`}
                  className="absolute"
                  style={{ left: xs[c], top: row * ROW, width: widths[c], height: NODE_HEIGHT }}
                >
                  {cell.node}
                </div>
              ),
          ),
        )}
      </div>
    </div>
  )
}

/** `W2 R3`: how many types a system writes and reads, or how many systems write and read a type. */
function Counts({ item }: { item: FlowSystem | FlowType }) {
  const { writes, reads } = accessCounts(item)
  return (
    <span className="ml-auto shrink-0 font-mono text-[10px] text-text-tertiary">
      <span className="text-warning">W{writes}</span> <span className="text-info">R{reads}</span>
    </span>
  )
}

/** The warning on a type that systems contend for. */
function Contended({ count }: { count: number }) {
  return (
    <Hint text={`${count} pairs of systems contend for this, so they can't run in parallel`}>
      <span className="flex shrink-0 items-center text-warning">
        <TriangleAlert className="size-3" />
      </span>
    </Hint>
  )
}

const NODE_CLASS = cn(
  'flex size-full items-center gap-2 overflow-hidden rounded-md border bg-card px-2 text-left',
  'transition-opacity hover:bg-surface-hover',
)

type NodeProps = Pick<FlowViewProps, 'selected' | 'related' | 'onHover' | 'onSelect'>

/** Hover and click handlers for anything that picks out `focus`. */
function focusHandlers(props: Pick<FlowViewProps, 'onHover' | 'onSelect'>, focus: FlowFocus) {
  return {
    onMouseEnter: () => props.onHover(focus),
    onMouseLeave: () => props.onHover(undefined),
    onFocus: () => props.onHover(focus),
    onBlur: () => props.onHover(undefined),
    onClick: () => props.onSelect(focus),
  }
}

const isSelected = (selected: FlowFocus | undefined, focus: FlowFocus) =>
  selected?.kind === focus.kind && selected.name === focus.name

function systemCell(system: FlowSystem, props: NodeProps): Cell {
  const focus: FlowFocus = { kind: 'system', name: system.name }
  const label = systemLabel(system.name)
  const shown = fitName(label)
  const faded = props.related !== undefined && !props.related.systems.has(system.name)
  const width = textWidth(shown, SYSTEM_FONT) + SYSTEM_EXTRA + (system.broad ? BROAD_EXTRA : 0)
  return {
    width,
    node: (
      <button
        type="button"
        title={system.name}
        aria-label={label}
        aria-pressed={isSelected(props.selected, focus)}
        className={cn(
          NODE_CLASS,
          'font-mono text-xs',
          isSelected(props.selected, focus) && 'border-primary',
          faded && 'opacity-35',
        )}
        {...focusHandlers(props, focus)}
      >
        <span className="truncate">{shown}</span>
        {system.broad && <Tag alert>ALL</Tag>}
        <Counts item={system} />
      </button>
    ),
  }
}

type TypeCellProps = NodeProps & Pick<FlowViewProps, 'typeLabel' | 'conflicts'>

function typeCell(type: FlowType, props: TypeCellProps): Cell {
  const focus: FlowFocus = { kind: 'type', name: type.name }
  const label = props.typeLabel(type.name)
  const shown = fitName(label)
  const contended = props.conflicts.get(type.name) ?? 0
  const faded = props.related !== undefined && !props.related.types.has(type.name)
  const width = textWidth(shown, TYPE_FONT) + TYPE_EXTRA + (contended > 0 ? CONTENDED_EXTRA : 0)
  return {
    width,
    node: (
      <button
        type="button"
        title={type.name}
        aria-label={label}
        aria-pressed={isSelected(props.selected, focus)}
        className={cn(
          NODE_CLASS,
          'text-[13px]',
          isSelected(props.selected, focus) && 'border-primary',
          faded && 'opacity-35',
        )}
        {...focusHandlers(props, focus)}
      >
        <Tag>{type.message ? 'MSG' : type.resource ? 'RES' : 'COMP'}</Tag>
        <span className="truncate">{shown}</span>
        {contended > 0 && <Contended count={contended} />}
        <Counts item={type} />
      </button>
    ),
  }
}

/** Whether a line between a system and a type stays bright for the current focus. */
function lit(focus: FlowFocus | undefined, system: string, type: string) {
  if (!focus) return true
  return focus.kind === 'system' ? focus.name === system : focus.name === type
}

type Side = 'writers' | 'readers'

type GroupNodeProps = { group: SystemGroup; side: Side; open: boolean; faded: boolean; onToggle: () => void }

/** A module's systems folded into one row, which opens on click. */
function GroupNode({ group, side, open, faded, onToggle }: GroupNodeProps) {
  const Icon = open ? ChevronDown : ChevronRight
  return (
    <button
      type="button"
      aria-expanded={open}
      // Named for its side, since the same module can show on both.
      aria-label={`${open ? 'Fold' : 'Unfold'} ${moduleLabel(group.module)} ${side}`}
      title={group.module || 'Systems outside any module'}
      className={cn(
        open
          ? 'flex size-full items-center gap-1.5 px-1 text-left text-xs text-text-secondary'
          : NODE_CLASS,
        open && 'hover:text-foreground',
        !open && 'border-dashed font-mono text-xs',
        faded && 'opacity-35',
      )}
      onClick={onToggle}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate font-medium">{moduleLabel(group.module)}</span>
      <span className="ml-auto shrink-0 text-[10px] text-text-tertiary">{group.systems.length} systems</span>
    </button>
  )
}

/**
 * The writers or readers of the focused type, grouped by module when there are several. A
 * folded module is one row, with one line standing for its systems. Lines run to row 0 of the
 * next or previous column, and the caller moves them to where the type sits.
 */
function sideColumn(
  props: FlowViewProps,
  side: Side,
  type: string,
  systems: FlowSystem[],
  isOpen: (module: string) => boolean,
  toggle: (module: string) => void,
) {
  const { focus } = props
  const writes = side === 'writers'
  // Lines run from writers to the type, and from the type to readers.
  const column = writes ? 0 : 1
  const line = (row: number) => (writes ? { from: row, to: 0 } : { from: 0, to: row })
  const cells: Cell[] = []
  const edges: Edge[] = []

  function addSystem(system: FlowSystem) {
    const row = cells.length
    cells.push(systemCell(system, props))
    edges.push({ key: `${side}:${system.name}`, column, ...line(row), writes, faded: !lit(focus, system.name, type) })
  }

  const groups = groupSystems(systems)
  if (groups.length < 2) {
    systems.forEach(addSystem)
    return { cells, edges }
  }
  for (const group of groups) {
    const open = isOpen(group.module)
    const row = cells.length
    const members = new Set(group.systems.map(({ name }) => name))
    const touchesFocus = !focus || focus.kind === 'type' || members.has(focus.name)
    cells.push({
      width: textWidth(moduleLabel(group.module), MODULE_FONT) + GROUP_EXTRA,
      node: (
        <GroupNode
          group={group}
          side={side}
          open={open}
          faded={!open && !touchesFocus}
          onToggle={() => toggle(group.module)}
        />
      ),
    })
    if (open) {
      group.systems.forEach(addSystem)
      continue
    }
    const bright = !focus || (focus.kind === 'type' ? focus.name === type : members.has(focus.name))
    edges.push({
      key: `${side}:group:${group.module}`,
      column,
      ...line(row),
      writes,
      count: group.systems.length,
      faded: !bright,
    })
  }
  return { cells, edges }
}

/** A note in place of a column's nodes, such as when nothing writes a type. */
function noteCell(text: string): Cell {
  return {
    width: 0,
    node: <p className="flex h-full items-center px-2 text-xs text-text-tertiary">{text}</p>,
  }
}

/** `cells`, or a note when there are none. */
const orNote = (cells: Cell[], text: string) => (cells.length > 0 ? cells : [noteCell(text)])

/** Puts `cell` at `row`, with gaps above it. */
const at = (row: number, cell: Cell): Cell[] => [...Array<Cell>(row).fill(null), cell]

/**
 * The selected type or system with what connects to it: a type between the systems that
 * write it and the ones that read it, or a system between the types it reads and the ones it
 * writes. Clicking any of them moves the focus there.
 */
export function FocusView(props: FlowViewProps) {
  useFontsLoaded()
  const { flow, selected } = props
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const columns = selected && focusColumns(flow, selected)
  if (!columns) return <StartingPoints {...props} />

  if (columns.kind === 'system') {
    const { system, reads, writes } = columns
    const left = orNote(reads.map((type) => typeCell(type, props)), 'Reads nothing here')
    const right = orNote(writes.map((type) => typeCell(type, props)), 'Writes nothing here')
    const centre = Math.floor((Math.max(left.length, right.length) - 1) / 2)
    const edges: Edge[] = [
      ...reads.map((type, row) => ({
        key: `reads:${type.name}`,
        column: 0,
        from: row,
        to: centre,
        writes: false,
        faded: !lit(props.focus, system.name, type.name),
      })),
      ...writes.map((type, row) => ({
        key: `writes:${type.name}`,
        column: 1,
        from: centre,
        to: row,
        writes: true,
        faded: !lit(props.focus, system.name, type.name),
      })),
    ]
    return (
      <div className="flex flex-col gap-3">
        {system.broad && (
          <p className="text-[13px] text-warning">This system has exclusive access, so it can touch anything.</p>
        )}
        <Columns titles={['Reads', 'System', 'Writes']} columns={[left, at(centre, systemCell(system, props)), right]} edges={edges} />
      </div>
    )
  }

  const { type, writers, readers } = columns
  const toggle = (module: string, open: boolean) => setOpened({ ...opened, [module]: !open })
  const side = (which: Side, systems: FlowSystem[]) => {
    const isOpen = (module: string) => opened[module] ?? systems.length <= FOLD_SYSTEMS_AT
    return sideColumn(props, which, type.name, systems, isOpen, (module) => toggle(module, isOpen(module)))
  }
  const left = side('writers', writers)
  const right = side('readers', readers)
  const leftCells = orNote(left.cells, 'No system writes this')
  const rightCells = orNote(right.cells, 'No system reads this')
  const centre = Math.floor((Math.max(leftCells.length, rightCells.length) - 1) / 2)
  // The sides were laid out with the type at row 0, so their lines move to where it sits.
  const edges = [
    ...left.edges.map((edge) => ({ ...edge, to: centre })),
    ...right.edges.map((edge) => ({ ...edge, from: centre })),
  ]
  return (
    <Columns
      titles={['Written by', 'Data', 'Read by']}
      columns={[leftCells, at(centre, typeCell(type, props)), rightCells]}
      edges={edges}
    />
  )
}

/** What the Flow view shows with nothing selected: a pointer to the list, and places to start. */
function StartingPoints(props: FlowViewProps) {
  const { flow, selected, typeLabel } = props
  const start = startingPoints(flow)
  const item = (focus: FlowFocus, label: string, counted: FlowSystem | FlowType, mono: boolean) => (
    <li key={focus.name}>
      <button
        type="button"
        title={focus.name}
        aria-label={label}
        className={cn(
          'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left hover:bg-surface-hover',
          mono ? 'font-mono text-xs' : 'text-[13px]',
        )}
        {...focusHandlers(props, focus)}
      >
        <span className="truncate">{fitName(label)}</span>
        <Counts item={counted} />
      </button>
    </li>
  )
  const hidden = selected && (selected.kind === 'type' ? typeLabel(selected.name) : systemLabel(selected.name))
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <p className="text-sm text-text-secondary">
        {hidden && `${hidden} is hidden by the filters. `}
        Pick a component, resource, message or system from the list to see what writes and reads it, or
        start with one of these.
      </p>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-xs font-medium text-text-secondary">Most connected types</p>
          <ul>
            {start.types.map((type) =>
              item({ kind: 'type', name: type.name }, typeLabel(type.name), type, false),
            )}
          </ul>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-xs font-medium text-text-secondary">Busiest systems</p>
          <ul>
            {start.systems.map((system) =>
              item({ kind: 'system', name: system.name }, systemLabel(system.name), system, true),
            )}
          </ul>
        </div>
      </div>
    </div>
  )
}

/**
 * Every type and system in the schedule, by kind, to pick one to focus on. It scrolls on its
 * own, and brings the selection into view when it changes elsewhere.
 */
export function FlowRail({ expandAll, className, ...props }: FlowViewProps & { expandAll: boolean; className?: string }) {
  const { flow, selected, typeLabel, conflicts } = props
  const sections = railSections(flow, typeLabel)
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const box = useRef<HTMLElement>(null)
  const chosen = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const row = chosen.current
    const list = box.current
    if (!row || !list) return
    // Scrolls the list alone, not the page, as scrollIntoView would.
    const top = row.offsetTop
    const bottom = top + row.offsetHeight
    if (top < list.scrollTop) list.scrollTop = top - 32
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 32
  }, [selected?.kind, selected?.name])

  const many = flow.systems.length > FOLD_SYSTEMS_AT
  const selectedModule = selected?.kind === 'system' ? moduleOf(selected.name) : undefined
  const isOpen = (module: string) => opened[module] ?? (expandAll || !many || module === selectedModule)

  const row = (focus: FlowFocus, label: string, item: FlowSystem | FlowType, extra?: ReactNode) => {
    const on = isSelected(selected, focus)
    return (
      <li key={focus.name}>
        <button
          ref={on ? chosen : undefined}
          type="button"
          title={focus.name}
          aria-label={label}
          aria-pressed={on}
          className={cn(
            'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left hover:bg-surface-hover',
            focus.kind === 'system' ? 'font-mono text-xs' : 'text-[13px]',
            on && 'bg-accent text-primary',
          )}
          {...focusHandlers(props, focus)}
        >
          <span className="truncate">{label}</span>
          {extra}
          <Counts item={item} />
        </button>
      </li>
    )
  }

  const typeSection = (title: string, types: FlowType[]) =>
    types.length > 0 && (
      <section key={title} aria-label={title} className="flex flex-col gap-0.5">
        <h3 className="px-2 text-xs font-medium text-text-secondary">
          {title} <span className="text-text-tertiary">{types.length}</span>
        </h3>
        <ul>
          {types.map((type) => {
            const contended = conflicts.get(type.name) ?? 0
            return row(
              { kind: 'type', name: type.name },
              typeLabel(type.name),
              type,
              contended > 0 && <Contended count={contended} />,
            )
          })}
        </ul>
      </section>
    )

  return (
    <nav ref={box} aria-label="Systems and types" className={cn('relative flex flex-col gap-4 overflow-y-auto p-3', className)}>
      {typeSection('Components', sections.components)}
      {typeSection('Resources', sections.resources)}
      {typeSection('Messages', sections.messages)}
      {sections.systems.length > 0 && (
        <section aria-label="Systems" className="flex flex-col gap-0.5">
          <h3 className="px-2 text-xs font-medium text-text-secondary">
            Systems <span className="text-text-tertiary">{flow.systems.length}</span>
          </h3>
          {sections.systems.map((group) => {
            const open = isOpen(group.module)
            const Icon = open ? ChevronDown : ChevronRight
            const one = sections.systems.length === 1
            return (
              <div key={group.module}>
                {!one && (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${open ? 'Fold' : 'Unfold'} ${moduleLabel(group.module)}`}
                    title={group.module || 'Systems outside any module'}
                    className="flex w-full items-center gap-1.5 rounded-sm px-1 py-1 text-left text-xs text-text-secondary hover:text-foreground"
                    onClick={() => setOpened({ ...opened, [group.module]: !open })}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate font-medium">{moduleLabel(group.module)}</span>
                    <span className="ml-auto shrink-0 text-[10px] text-text-tertiary">{group.systems.length}</span>
                  </button>
                )}
                {(open || one) && (
                  <ul className={cn(!one && 'pl-3')}>
                    {group.systems.map((system) =>
                      row(
                        { kind: 'system', name: system.name },
                        systemLabel(system.name),
                        system,
                        system.broad && <Tag alert>ALL</Tag>,
                      ),
                    )}
                  </ul>
                )}
              </div>
            )
          })}
        </section>
      )}
    </nav>
  )
}

/**
 * Systems as rows and types as columns, with W or R where one touches the other. It has no
 * lines to tangle, so it stays readable however many there are.
 */
export function MatrixView(props: FlowViewProps) {
  const { flow, focus, related } = props
  const groups = groupSystems(flow.systems)
  const grouped = groups.length > 1
  const rowFaded = (system: string) => related !== undefined && !related.systems.has(system)
  const columnFaded = (type: string) => related !== undefined && !related.types.has(type)

  function cell(system: FlowSystem, type: FlowType) {
    const writes = system.writes.includes(type.name)
    const reads = system.reads.includes(type.name)
    const label = props.typeLabel(type.name)
    const name = systemLabel(system.name)
    // The row and column of whatever is in focus are outlined, to follow across the grid.
    const crossed = focus?.name === (focus?.kind === 'system' ? system.name : type.name)
    return (
      <td
        key={type.name}
        title={`${name} ${writes ? 'writes' : reads ? 'reads' : "doesn't touch"} ${label}`}
        className={cn(
          'size-6 border border-border/50 text-center font-mono text-[10px] font-semibold',
          writes && 'bg-warning-subtle text-warning',
          reads && 'bg-info-subtle text-info',
          crossed && 'outline outline-1 outline-primary/40',
          (rowFaded(system.name) || columnFaded(type.name)) && 'opacity-30',
        )}
        onMouseEnter={() => props.onHover({ kind: 'system', name: system.name })}
        onMouseLeave={() => props.onHover(undefined)}
      >
        {writes ? 'W' : reads ? 'R' : ''}
      </td>
    )
  }

  function row(system: FlowSystem) {
    return (
      <tr key={system.name}>
        <th
          scope="row"
          className={cn(
            'sticky left-0 z-10 bg-card pr-3 text-left font-mono text-xs font-normal whitespace-nowrap',
            rowFaded(system.name) && 'opacity-35',
          )}
        >
          <button
            type="button"
            title={system.name}
            aria-label={systemLabel(system.name)}
            aria-pressed={props.selected?.kind === 'system' && props.selected.name === system.name}
            className={cn(
              'rounded-sm px-1 hover:bg-surface-hover',
              props.selected?.name === system.name && 'text-primary',
            )}
            onMouseEnter={() => props.onHover({ kind: 'system', name: system.name })}
            onMouseLeave={() => props.onHover(undefined)}
            onClick={() => props.onSelect({ kind: 'system', name: system.name })}
          >
            {fitName(systemLabel(system.name))}
          </button>
        </th>
        {flow.types.map((type) => cell(system, type))}
      </tr>
    )
  }

  return (
    <table className="border-separate border-spacing-0">
      <thead>
        <tr>
          <th className="sticky top-0 left-0 z-20 bg-card" />
          {flow.types.map((type) => {
            const contended = props.conflicts.get(type.name) ?? 0
            return (
              <th
                key={type.name}
                scope="col"
                className={cn(
                  'sticky top-0 z-10 bg-card align-bottom font-normal',
                  columnFaded(type.name) && 'opacity-35',
                )}
              >
                <button
                  type="button"
                  title={contended > 0 ? `${type.name}: ${contended} conflicting pairs` : type.name}
                  aria-label={props.typeLabel(type.name)}
                  aria-pressed={props.selected?.kind === 'type' && props.selected.name === type.name}
                  // Written upwards, so a column stays one cell wide.
                  className={cn(
                    'flex rotate-180 items-center gap-1 rounded-sm px-0.5 py-1 text-xs whitespace-nowrap',
                    '[writing-mode:vertical-rl] hover:bg-surface-hover',
                    props.selected?.name === type.name && 'text-primary',
                    contended > 0 && 'text-warning',
                  )}
                  onMouseEnter={() => props.onHover({ kind: 'type', name: type.name })}
                  onMouseLeave={() => props.onHover(undefined)}
                  onClick={() => props.onSelect({ kind: 'type', name: type.name })}
                >
                  <span>{fitName(props.typeLabel(type.name))}</span>
                  {contended > 0 && <TriangleAlert className="size-3 shrink-0" />}
                </button>
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody>
        {grouped
          ? groups.flatMap((group) => [
              <tr key={`group:${group.module}`}>
                <th
                  scope="rowgroup"
                  colSpan={flow.types.length + 1}
                  title={group.module}
                  className={cn(
                    'sticky left-0 bg-card pt-3 pb-1 text-left',
                    'text-xs font-medium text-text-secondary',
                  )}
                >
                  {moduleLabel(group.module)}
                </th>
              </tr>,
              ...group.systems.map(row),
            ])
          : flow.systems.map(row)}
      </tbody>
    </table>
  )
}
