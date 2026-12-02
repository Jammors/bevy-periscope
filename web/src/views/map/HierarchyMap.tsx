import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { ChevronRight, ListTree } from 'lucide-react'
import {
  CHILD_OF_COMPONENT,
  type HierarchyRow,
  listHierarchy,
  NAME_COMPONENT,
  parseEntityLabel,
  type Connection,
  type EntityId,
} from '@/brp/world'
import { Console, CONSOLE_BODY } from '@/components/Console'
import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import {
  buildForest,
  displayName,
  type Edge,
  layoutTree,
  metaText,
  NODE_HEIGHT,
  autoExpanded,
  PAGE_SIZE,
  pathTo,
  summarize,
  type TreeNode,
} from '@/hierarchy/tree'
import { useRoute } from '@/lib/route'
import { useLoad } from '@/lib/useLoad'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { EntityDetailsSidebar } from '@/views/map/EntityDetails'
import { cn } from '@/lib/utils'
import { LoadingPanel, LoadingText } from '@/components/Loading'

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

const WATCHED_TYPES = [NAME_COMPONENT, CHILD_OF_COMPONENT]

function edgePath({ from, to }: Edge) {
  const startY = from.y + NODE_HEIGHT / 2
  const endY = to.y + NODE_HEIGHT / 2
  const middle = (from.x + to.x) / 2
  return `M${from.x} ${startY}C${middle} ${startY} ${middle} ${endY} ${to.x} ${endY}`
}

type NodeCardProps = {
  node: TreeNode
  x: number
  y: number
  width: number
  selected: boolean
  onPath: boolean
  open: boolean
  onSelect: () => void
  onToggle: () => void
}

function NodeCard({ node, x, y, width, selected, onPath, open, onSelect, onToggle }: NodeCardProps) {
  const full = node.name ?? 'Unnamed'
  const label = displayName(node)
  const border = selected ? 'border-primary' : onPath ? 'border-input' : 'border-border'
  return (
    <div
      style={{ left: x, top: y, width, height: NODE_HEIGHT }}
      // Raised while hovered or focused, so the full name drawn over it sits above the neighbours.
      className="group absolute hover:z-10 focus-within:z-10"
    >
      <div
        className={cn(
          'flex size-full items-stretch overflow-hidden rounded-md border bg-card text-[13px]',
          border,
        )}
      >
        <Hint text={`Show ${full}'s details`}>
          <button
            type="button"
            aria-pressed={selected}
            aria-label={full}
            className={cn(
              'flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2 text-left',
              'hover:bg-surface-hover',
            )}
            onClick={onSelect}
          >
            <span className={cn('truncate', !node.name && 'text-text-tertiary')}>{label}</span>
            <span className="truncate font-mono text-[11px] text-text-tertiary">{metaText(node)}</span>
          </button>
        </Hint>
        {node.children.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${full}`}
            className={cn(
              'flex w-7 shrink-0 items-center justify-center border-l text-text-secondary',
              'hover:bg-surface-hover',
            )}
            onClick={onToggle}
          >
            <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          </button>
        )}
      </div>
      {label !== full && (
        // The whole name, shown over the node and past its edge while it's hovered or focused.
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute top-0 left-0 hidden min-w-full rounded-md border bg-card',
            'px-2 py-1 shadow-md',
            'group-focus-within:block group-hover:block',
            border,
          )}
        >
          <p className="text-[13px] whitespace-nowrap">{full}</p>
          <p className="font-mono text-[11px] text-text-tertiary">{metaText(node)}</p>
        </div>
      )}
    </div>
  )
}

export function HierarchyMap({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  // A large world's trees are drawn as their parts arrive.
  const load = useCallback(
    (report: (partial: HierarchyRow[]) => void) => listHierarchy(client, registry, report),
    [client, registry],
  )
  const hierarchy = useLoad(load)
  useRefreshOnChange(hierarchy.reload, active, WATCHED_TYPES)
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map())
  const [shown, setShown] = useState<Map<string, number>>(new Map())
  // Starts on whichever entity the Entities tab has open, so coming back shows where it sits.
  const { route } = useRoute()
  const [selected, setSelected] = useState<EntityId | undefined>(() => {
    const open = route.params.entities?.entity
    return open === undefined ? undefined : parseEntityLabel(open)
  })

  const forest = useMemo(() => buildForest(hierarchy.data ?? []), [hierarchy.data])
  const stats = useMemo(() => summarize(forest.roots), [forest])

  const expanded = useMemo(() => {
    const open = autoExpanded(forest.roots)
    toggled.forEach((isOpen, key) => (isOpen ? open.add(key) : open.delete(key)))
    return open
  }, [forest, toggled])

  const layout = useMemo(() => layoutTree(forest.roots, expanded, shown), [forest, expanded, shown])
  const selectedKey = selected === undefined ? undefined : String(selected)
  const path = useMemo(() => pathTo(forest.nodes, selectedKey), [forest, selectedKey])

  function toggle(key: string) {
    setToggled(new Map(toggled).set(key, !expanded.has(key)))
  }

  function showMore(group: string) {
    setShown(new Map(shown).set(group, (shown.get(group) ?? PAGE_SIZE) + PAGE_SIZE))
  }

  if (hierarchy.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {hierarchy.error}
      </p>
    )
  }

  const loading = hierarchy.status === 'loading'
  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {loading && stats.entities === 0
              ? <LoadingText />
              : loading
                ? <LoadingText>{stats.entities} entities so far…</LoadingText>
                : `${stats.entities} entities in ${stats.roots} ${stats.roots === 1 ? 'tree' : 'trees'}`}
          </p>
          <Button variant="outline" size="sm" onClick={() => setToggled(new Map())}>
            Reset view
          </Button>
          <Button variant="outline" size="sm" onClick={hierarchy.reload}>
            Refresh
          </Button>
        </>
      }
      stats={[
        { label: 'In hierarchies', value: stats.entities },
        { label: 'Trees', value: stats.roots },
        { label: 'Deepest level', value: stats.deepest },
        { label: 'Most children', value: stats.widest },
      ]}
    >
      <div className={cn('flex', CONSOLE_BODY)}>
      {loading && stats.entities === 0 ? (
        <LoadingPanel label="Reading parents and children…" className="min-w-0 flex-1" />
      ) : !loading && stats.entities === 0 ? (
        <Empty>
          <EmptyHeader className="max-w-md">
            <EmptyMedia variant="icon">
              <ListTree />
            </EmptyMedia>
            <EmptyTitle>No parent and child entities yet</EmptyTitle>
            <EmptyDescription>
              Entities joined with ChildOf appear here, so restart the app if you added them
              recently. Everything else is on the Entities tab.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="min-w-0 flex-1 overflow-auto bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-size-[24px_24px] p-6">
          <div className="relative" style={{ width: layout.width, height: layout.height }}>
            <svg
              aria-hidden="true"
              width={layout.width}
              height={layout.height}
              className="absolute inset-0"
              fill="none"
            >
              {layout.edges.map((edge) => {
                const active = path.has(edge.toKey)
                return (
                  <path
                    key={`${edge.toKey}:${edge.to.y}`}
                    d={edgePath(edge)}
                    stroke={active ? 'var(--primary)' : 'var(--ps-border-control)'}
                    strokeWidth={active ? 2 : 1}
                  />
                )
              })}
            </svg>
            {layout.nodes.map(({ node, x, y, width }) => (
              <NodeCard
                key={node.key}
                node={node}
                x={x}
                y={y}
                width={width}
                selected={node.key === selectedKey}
                onPath={path.has(node.key)}
                open={expanded.has(node.key)}
                onSelect={() => setSelected(node.id)}
                onToggle={() => toggle(node.key)}
              />
            ))}
            {layout.more.map(({ parentKey, hidden, x, y, width }) => (
              <Button
                key={parentKey}
                variant="outline"
                className="absolute"
                style={{ left: x, top: y, width, height: NODE_HEIGHT }}
                onClick={() => showMore(parentKey)}
              >
                Show more ({hidden} hidden)
              </Button>
            ))}
          </div>
        </div>
      )}
      <EntityDetailsSidebar
        connection={connection}
        entity={selected}
        active={active}
        hint="Select an entity to see its details."
      />
      </div>
    </Console>
  )
}
