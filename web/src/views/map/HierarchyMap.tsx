import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  CHILD_OF_COMPONENT,
  entityLabel,
  listHierarchy,
  NAME_COMPONENT,
  parseEntityLabel,
  type Connection,
  type EntityId,
} from '@/brp/world'
import { Console } from '@/components/Console'
import { Button } from '@/components/ui/button'
import {
  buildForest,
  type Edge,
  layoutTree,
  NODE_HEIGHT,
  NODE_WIDTH,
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

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

const WATCHED_TYPES = [NAME_COMPONENT, CHILD_OF_COMPONENT]

function edgePath({ from, to }: Edge) {
  const startX = from.x + NODE_WIDTH
  const startY = from.y + NODE_HEIGHT / 2
  const endY = to.y + NODE_HEIGHT / 2
  const middle = (startX + to.x) / 2
  return `M${startX} ${startY}C${middle} ${startY} ${middle} ${endY} ${to.x} ${endY}`
}

type NodeCardProps = {
  node: TreeNode
  x: number
  y: number
  selected: boolean
  onPath: boolean
  open: boolean
  onSelect: () => void
  onToggle: () => void
}

function NodeCard({ node, x, y, selected, onPath, open, onSelect, onToggle }: NodeCardProps) {
  const label = node.name ?? 'Unnamed'
  return (
    <div
      style={{ left: x, top: y, width: NODE_WIDTH, height: NODE_HEIGHT }}
      className={cn(
        'absolute flex items-stretch overflow-hidden rounded-md border bg-card text-[13px]',
        selected ? 'border-primary' : onPath ? 'border-input' : 'border-border',
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        title={`Show ${label}'s details`}
        className="flex min-w-0 flex-1 items-center gap-2 px-2 text-left hover:bg-surface-hover"
        onClick={onSelect}
      >
        <span className={cn('truncate', !node.name && 'text-text-tertiary')}>{label}</span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-text-tertiary">
          {entityLabel(node.id)}
        </span>
      </button>
      {node.children.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
          className="flex shrink-0 items-center gap-0.5 border-l px-1.5 font-mono text-[11px] text-text-secondary hover:bg-surface-hover"
          onClick={onToggle}
        >
          {node.children.length}
          <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} />
        </button>
      )}
    </div>
  )
}

export function HierarchyMap({ connection, switcher, active }: MapViewProps) {
  const { client } = connection
  const load = useCallback(() => listHierarchy(client), [client])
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
            {loading
              ? 'Loading…'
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
      <div className="flex h-180">
      {!loading && stats.entities === 0 ? (
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 p-6 text-center">
          <p className="font-semibold">No parent and child entities yet</p>
          <p className="text-sm text-text-secondary">
            Entities joined with ChildOf appear here, so restart the app if you added them
            recently. Everything else is on the Entities tab.
          </p>
        </div>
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
            {layout.nodes.map(({ node, x, y }) => (
              <NodeCard
                key={node.key}
                node={node}
                x={x}
                y={y}
                selected={node.key === selectedKey}
                onPath={path.has(node.key)}
                open={expanded.has(node.key)}
                onSelect={() => setSelected(node.id)}
                onToggle={() => toggle(node.key)}
              />
            ))}
            {layout.more.map(({ parentKey, hidden, x, y }) => (
              <Button
                key={parentKey}
                variant="outline"
                className="absolute"
                style={{ left: x, top: y, width: NODE_WIDTH, height: NODE_HEIGHT }}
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
