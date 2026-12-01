import { type ReactNode, useState } from 'react'
import { ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react'
import { Tag } from '@/components/Console'
import { Hint } from '@/components/Hint'
import type { Flow, FlowSystem, FlowType } from '@/map/dataflow'
import { systemLabel } from '@/map/dataflow'
import {
  accessCounts,
  type FlowFocus,
  flowColumns,
  groupSystems,
  moduleLabel,
  type SystemGroup,
} from '@/map/flowLayout'
import { cn } from '@/lib/utils'

const ROW = 44
const NODE_WIDTH = 200
// Room for the lines between columns, narrow enough that Flow's three columns fit beside the inspector.
const GAP = 100
const NODE_HEIGHT = 36
// With more systems than this, module groups start folded.
const FOLD_SYSTEMS_AT = 20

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

function columnX(column: number) {
  return column * (NODE_WIDTH + GAP)
}

function curve({ column, from, to }: Edge) {
  const startX = columnX(column) + NODE_WIDTH
  const endX = columnX(column + 1)
  const startY = from * ROW + NODE_HEIGHT / 2
  const endY = to * ROW + NODE_HEIGHT / 2
  const middle = (startX + endX) / 2
  return `M${startX} ${startY}C${middle} ${startY} ${middle} ${endY} ${endX} ${endY}`
}

/** Columns of nodes, joined by curves from each column to the next. */
function Columns({ columns, edges }: { columns: ReactNode[][]; edges: Edge[] }) {
  const rows = Math.max(1, ...columns.map((column) => column.length))
  const width = columnX(columns.length - 1) + NODE_WIDTH
  // Faded lines go first, so the highlighted ones draw over them.
  const sorted = edges.toSorted((a, b) => Number(b.faded) - Number(a.faded))
  return (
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
                x={columnX(edge.column + 1) - 6}
                y={edge.to * ROW + NODE_HEIGHT / 2 - 4}
                textAnchor="end"
                className="fill-text-secondary font-mono text-[10px]"
              >
                ×{edge.count}
              </text>
            )}
          </g>
        ))}
      </svg>
      {columns.map((column, c) =>
        column.map((node, row) => (
          <div
            key={`${c}:${row}`}
            className="absolute"
            style={{ left: columnX(c), top: row * ROW, width: NODE_WIDTH, height: NODE_HEIGHT }}
          >
            {node}
          </div>
        )),
      )}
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

const NODE_CLASS = cn(
  'flex size-full items-center gap-2 overflow-hidden rounded-md border bg-card px-2 text-left',
  'transition-opacity hover:bg-surface-hover',
)

type NodeProps = Pick<FlowViewProps, 'selected' | 'related' | 'onHover' | 'onSelect'>

function SystemNode({ system, ...props }: NodeProps & { system: FlowSystem }) {
  const focus: FlowFocus = { kind: 'system', name: system.name }
  const label = systemLabel(system.name)
  const faded = props.related !== undefined && !props.related.systems.has(system.name)
  return (
    <button
      type="button"
      title={system.name}
      aria-label={label}
      aria-pressed={props.selected?.kind === 'system' && props.selected.name === system.name}
      className={cn(
        NODE_CLASS,
        'font-mono text-xs',
        props.selected?.name === system.name && 'border-primary',
        faded && 'opacity-35',
      )}
      onMouseEnter={() => props.onHover(focus)}
      onMouseLeave={() => props.onHover(undefined)}
      onFocus={() => props.onHover(focus)}
      onBlur={() => props.onHover(undefined)}
      onClick={() => props.onSelect(focus)}
    >
      <span className="truncate">{label}</span>
      {system.broad && <Tag alert>ALL</Tag>}
      <Counts item={system} />
    </button>
  )
}

function TypeNode({
  type,
  typeLabel,
  conflicts,
  ...props
}: NodeProps & { type: FlowType; typeLabel: (name: string) => string; conflicts: Map<string, number> }) {
  const focus: FlowFocus = { kind: 'type', name: type.name }
  const contended = conflicts.get(type.name) ?? 0
  const faded = props.related !== undefined && !props.related.types.has(type.name)
  return (
    <button
      type="button"
      title={type.name}
      aria-label={typeLabel(type.name)}
      aria-pressed={props.selected?.kind === 'type' && props.selected.name === type.name}
      className={cn(
        NODE_CLASS,
        'text-[13px]',
        props.selected?.name === type.name && 'border-primary',
        faded && 'opacity-35',
      )}
      onMouseEnter={() => props.onHover(focus)}
      onMouseLeave={() => props.onHover(undefined)}
      onFocus={() => props.onHover(focus)}
      onBlur={() => props.onHover(undefined)}
      onClick={() => props.onSelect(focus)}
    >
      <Tag>{type.message ? 'MSG' : type.resource ? 'RES' : 'COMP'}</Tag>
      <span className="truncate">{typeLabel(type.name)}</span>
      {contended > 0 && (
        <Hint text={`${contended} pairs of systems contend for this, so they can't run in parallel`}>
          <span
            className="flex shrink-0 items-center text-warning"
          >
            <TriangleAlert className="size-3" />
          </span>
        </Hint>
      )}
      <Counts item={type} />
    </button>
  )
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
 * One side of the Flow view: the systems that write the types, or the ones that read them,
 * grouped by module. A folded module is one row, with one line per type it touches.
 */
function sideColumn(
  props: FlowViewProps,
  side: Side,
  systems: FlowSystem[],
  typeRow: Map<string, number>,
  isOpen: (module: string) => boolean,
  toggle: (module: string) => void,
) {
  const { focus } = props
  const writes = side === 'writers'
  // Lines run from writers to types, and from types to readers.
  const column = writes ? 0 : 1
  const line = (row: number, type: string) => {
    const typeAt = typeRow.get(type) ?? 0
    return writes ? { from: row, to: typeAt } : { from: typeAt, to: row }
  }
  const nodes: ReactNode[] = []
  const edges: Edge[] = []

  function addSystem(system: FlowSystem) {
    const row = nodes.length
    nodes.push(<SystemNode key={system.name} system={system} {...props} />)
    for (const type of writes ? system.writes : system.reads) {
      edges.push({
        key: `${side}:${system.name}>${type}`,
        column,
        ...line(row, type),
        writes,
        faded: !lit(focus, system.name, type),
      })
    }
  }

  // Grouped on this side's access alone, so a folded module's lines are only writes or only reads.
  const original = new Map(systems.map((system) => [system.name, system]))
  const groups = groupSystems(
    systems.map((system) => (writes ? { ...system, reads: [] } : { ...system, writes: [] })),
  )
  if (groups.length < 2) {
    systems.forEach(addSystem)
    return { nodes, edges }
  }
  for (const group of groups) {
    const open = isOpen(group.module)
    const row = nodes.length
    const members = new Set(group.systems.map(({ name }) => name))
    const touchesFocus =
      !focus || (focus.kind === 'type' ? group.touches.has(focus.name) : members.has(focus.name))
    nodes.push(
      <GroupNode
        key={`group:${group.module}`}
        group={group}
        side={side}
        open={open}
        faded={!open && !touchesFocus}
        onToggle={() => toggle(group.module)}
      />,
    )
    if (open) {
      group.systems.forEach(({ name }) => addSystem(original.get(name)!))
      continue
    }
    for (const [type, { count }] of group.touches) {
      const bright = !focus || (focus.kind === 'type' ? focus.name === type : members.has(focus.name))
      edges.push({
        key: `${side}:${group.module}>${type}`,
        column,
        ...line(row, type),
        writes,
        count,
        faded: !bright,
      })
    }
  }
  return { nodes, edges }
}

/**
 * The systems that write each type on the left, the types in the middle, and the systems
 * that read them on the right, so data flows left to right. A system that does both shows
 * on both sides. Modules fold, on both sides at once.
 */
export function FlowView(props: FlowViewProps) {
  const { flow } = props
  const { writers, types, readers } = flowColumns(flow)
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const isOpen = (module: string) => opened[module] ?? flow.systems.length <= FOLD_SYSTEMS_AT
  const toggle = (module: string) => setOpened({ ...opened, [module]: !isOpen(module) })
  const typeRow = new Map(types.map(({ name }, i) => [name, i]))
  const left = sideColumn(props, 'writers', writers, typeRow, isOpen, toggle)
  const right = sideColumn(props, 'readers', readers, typeRow, isOpen, toggle)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex text-xs font-medium text-text-secondary">
        {['Written by', 'Data', 'Read by'].map((title, c) => (
          <span key={title} style={{ width: NODE_WIDTH, marginLeft: c === 0 ? 0 : GAP }}>
            {title}
          </span>
        ))}
      </div>
      <Columns
        columns={[
          left.nodes,
          types.map((type) => <TypeNode key={type.name} type={type} {...props} />),
          right.nodes,
        ]}
        edges={[...left.edges, ...right.edges]}
      />
    </div>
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
            aria-pressed={props.selected?.kind === 'system' && props.selected.name === system.name}
            className={cn(
              'max-w-56 truncate rounded-sm px-1 hover:bg-surface-hover',
              props.selected?.name === system.name && 'text-primary',
            )}
            onMouseEnter={() => props.onHover({ kind: 'system', name: system.name })}
            onMouseLeave={() => props.onHover(undefined)}
            onClick={() => props.onSelect({ kind: 'system', name: system.name })}
          >
            {systemLabel(system.name)}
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
                  'sticky top-0 z-10 h-36 bg-card align-bottom font-normal',
                  columnFaded(type.name) && 'opacity-35',
                )}
              >
                <button
                  type="button"
                  title={contended > 0 ? `${type.name}: ${contended} conflicting pairs` : type.name}
                  aria-pressed={props.selected?.kind === 'type' && props.selected.name === type.name}
                  // Written upwards, so a column stays one cell wide.
                  className={cn(
                    'flex max-h-36 rotate-180 items-center gap-1 rounded-sm px-0.5 py-1 text-xs',
                    '[writing-mode:vertical-rl] hover:bg-surface-hover',
                    props.selected?.name === type.name && 'text-primary',
                    contended > 0 && 'text-warning',
                  )}
                  onMouseEnter={() => props.onHover({ kind: 'type', name: type.name })}
                  onMouseLeave={() => props.onHover(undefined)}
                  onClick={() => props.onSelect({ kind: 'type', name: type.name })}
                >
                  <span className="truncate">{props.typeLabel(type.name)}</span>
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
