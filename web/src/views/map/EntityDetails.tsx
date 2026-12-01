import { ChevronRight } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import {
  type Connection,
  type EntityId,
  entityLabel,
  inspectEntity,
  NAME_COMPONENT,
} from '@/brp/world'
import { Pill, Tag } from '@/components/Console'
import { DetailsSidebar } from '@/components/DetailsSidebar'
import { PreviewLines } from '@/components/ValuePreview'
import { WatchButton } from '@/components/WatchPanel'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { isOwnType } from '@/lib/overview'
import { useRoute } from '@/lib/route'
import { cn } from '@/lib/utils'
import { useEntityWatch } from '@/lib/useEntityWatch'
import { useLoad } from '@/lib/useLoad'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { previewLines, roundTree } from '@/schema/preview'
import { type Registry, shortName } from '@/schema/registry'
import { buildTree } from '@/schema/tree'
import { LoadingPanel } from '@/components/Loading'

type Row = { typePath: string; value: unknown }

// Enough to see a value move, without the float noise that makes positions too long to read.
const DECIMALS = 3

/** A component's name, with its value under it a field to a line, wrapping rather than cut off. */
function ComponentLine({ registry, typePath, value }: Row & { registry: Registry }) {
  const lines = useMemo(
    () => previewLines(roundTree(buildTree(registry, typePath, value), DECIMALS)),
    [registry, typePath, value],
  )
  return (
    <li className="flex flex-col gap-0.5 px-4 py-1.5" title={typePath}>
      <span className="text-[13px]">{shortName(registry, typePath)}</span>
      <PreviewLines lines={lines} />
    </li>
  )
}

type EntityDetailsProps = {
  connection: Connection
  entity: EntityId
  active: boolean
  /** Whether Bevy's components show. Held by the view, so it lasts from entity to entity. */
  showBevy: boolean
  onShowBevyChange: (show: boolean) => void
}

/**
 * A few live details of one entity: each component on a line with its value, the app's own
 * first. The full inspector is on the Entities tab, one click away.
 */
export function EntityDetails({ connection, entity, active, showBevy, onShowBevyChange }: EntityDetailsProps) {
  const { client, registry } = connection
  const { go } = useRoute()
  const load = useCallback(() => inspectEntity(client, entity), [client, entity])
  const details = useLoad(load)
  useRefreshOnChange(details.reload, active)
  const components = useMemo(() => details.data && Object.keys(details.data.components), [details.data])
  const present = useMemo(
    () => details.data && [...Object.keys(details.data.components), ...Object.keys(details.data.errors)],
    [details.data],
  )
  const watch = useEntityWatch({
    connection,
    entity,
    components,
    present,
    active,
    onStructureChange: details.reload,
  })

  if (details.status === 'failed') {
    return <p className="p-4 text-sm text-text-secondary">This entity is gone from the world.</p>
  }
  if (!details.data) {
    return <LoadingPanel label="Reading components…" className="h-40" />
  }

  // Live values, for components it still has.
  const values = { ...details.data.components }
  for (const [typePath, value] of Object.entries(watch.values ?? {})) {
    if (typePath in values) {
      values[typePath] = value
    }
  }
  const rows = Object.entries(values)
    .map(([typePath, value]): Row => ({ typePath, value }))
    .toSorted((a, b) => shortName(registry, a.typePath).localeCompare(shortName(registry, b.typePath)))
  const own = rows.filter(({ typePath }) => isOwnType(registry, typePath))
  const engine = rows.filter(({ typePath }) => !isOwnType(registry, typePath))
  const unreadable = Object.keys(details.data.errors)
  const named = values[NAME_COMPONENT]
  const name = typeof named === 'string' ? named : undefined
  const label = entityLabel(entity)

  return (
    <div className="flex flex-col pb-3">
      <div className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <p className={name ? 'min-w-0 truncate font-medium' : 'text-text-tertiary'}>{name ?? 'Unnamed'}</p>
          <span className="font-mono text-[11px] text-text-tertiary">{label}</span>
          <span className="flex-1" />
          {watch.live && <Pill live>LIVE</Pill>}
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="xs" onClick={() => go('entities', { entity: label })}>
            Open in Entities
          </Button>
          <WatchButton item={{ kind: 'entity', entity, label: name ?? label }} />
        </div>
      </div>
      <ul aria-label="Components" className="flex flex-col pt-1.5">
        {own.map((row) => (
          <ComponentLine key={row.typePath} registry={registry} {...row} />
        ))}
        {unreadable.map((typePath) => (
          <li key={typePath} className="flex items-center gap-3 px-4 py-1.5" title={typePath}>
            <span className="text-[13px]">{shortName(registry, typePath)}</span>
            <span className="flex-1" />
            <Tag alert>OPAQUE</Tag>
          </li>
        ))}
      </ul>
      {engine.length > 0 && (
        <Collapsible open={showBevy} onOpenChange={onShowBevyChange}>
          <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-4 pt-3 pb-1.5 text-left font-mono text-[11px] tracking-[0.08em] text-text-tertiary uppercase select-none hover:text-text-secondary">
            <ChevronRight aria-hidden className={cn('size-3 shrink-0', showBevy && 'rotate-90')} />
            Bevy · {engine.length}
          </CollapsibleTrigger>
          {/* Kept in the page while closed, so find in page still reaches it and opens it, as with <details>. */}
          <CollapsibleContent hiddenUntilFound>
            <ul aria-label="Bevy components" className="flex flex-col">
              {engine.map((row) => (
                <ComponentLine key={row.typePath} registry={registry} {...row} />
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

type EntityDetailsSidebarProps = {
  connection: Connection
  entity: EntityId | undefined
  active: boolean
  /** Shown while nothing is selected, saying how to select something in this view. */
  hint: string
}

/** The details sidebar for a view of entities, showing whichever is selected. */
export function EntityDetailsSidebar({ connection, entity, active, hint }: EntityDetailsSidebarProps) {
  // Open to start with, since Bevy's components include ones like Transform worth seeing,
  // and held here, so folding them lasts from entity to entity.
  const [showBevy, setShowBevy] = useState(true)
  return (
    <DetailsSidebar>
      {entity === undefined ? (
        <p className="p-4 text-sm text-text-secondary">{hint}</p>
      ) : (
        // Keyed, so values don't light up as changed when moving to another entity.
        <EntityDetails
          key={String(entity)}
          connection={connection}
          entity={entity}
          active={active}
          showBevy={showBevy}
          onShowBevyChange={setShowBevy}
        />
      )}
    </DetailsSidebar>
  )
}
