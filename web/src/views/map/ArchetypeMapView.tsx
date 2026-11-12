import { type ReactNode, useCallback, useMemo, useState } from 'react'
import type { Connection, EntityId } from '@/brp/world'
import { Console } from '@/components/Console'
import { Button } from '@/components/ui/button'
import { useLoad } from '@/lib/useLoad'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { cn } from '@/lib/utils'
import { type Archetype, listArchetypes } from '@/map/archetypes'
import { isEngineCrate, shortName } from '@/schema/registry'
import { Inspector } from '@/views/Inspector'

const MAX_CHIPS = 6

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

/** Only structural changes matter here, which are always announced. */
const WATCHED_TYPES: string[] = []

function isUserComponent(typePath: string) {
  return !isEngineCrate(typePath.split('::')[0])
}

/** Puts the app's own components first, since those identify an archetype. */
function chips(archetype: Archetype) {
  const own = archetype.components.filter(isUserComponent)
  return [...own, ...archetype.components.filter((type) => !isUserComponent(type))]
}

export function ArchetypeMapView({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  const load = useCallback(() => listArchetypes(client), [client])
  const map = useLoad(load)
  useRefreshOnChange(map.reload, active, WATCHED_TYPES)
  const [selected, setSelected] = useState<{ key: string; entity: EntityId }>()
  const largest = useMemo(
    () => Math.max(1, ...(map.data?.archetypes.map(({ sampled }) => sampled) ?? [])),
    [map.data],
  )

  if (map.status === 'failed') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {map.error}
      </p>
    )
  }

  const data = map.data
  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {!data
              ? 'Loading…'
              : `${data.archetypes.length} archetypes${data.exact ? '' : `, estimated from ${data.sampled} of ${data.total} entities`}`}
          </p>
          <Button variant="outline" size="sm" onClick={map.reload}>
            Refresh
          </Button>
        </>
      }
      aside={
        selected ? (
          <Inspector
            active={active}
            connection={connection}
            entity={selected.entity}
            onDespawned={() => setSelected(undefined)}
          />
        ) : (
          <p className="p-5 text-sm text-text-secondary">
            Select an archetype to inspect an entity from it.
          </p>
        )
      }
      stats={[
        { label: 'Archetypes', value: data?.archetypes.length ?? '–' },
        { label: 'Entities', value: data?.total ?? '–' },
        {
          label: 'Largest',
          value: data?.archetypes[0]?.count ?? '–',
          note: data && !data.exact ? 'estimated' : undefined,
        },
      ]}
    >
      <div className="flex h-180 flex-wrap content-start gap-2 overflow-auto p-4">
        {data?.archetypes.map((archetype) => {
          const list = chips(archetype)
          return (
            <button
              key={archetype.key}
              type="button"
              aria-pressed={selected?.key === archetype.key}
              // Tile area follows entity count, within a readable range.
              style={{ flexGrow: Math.sqrt(archetype.sampled / largest) * 8 + 1 }}
              className={cn(
                'flex max-w-full min-w-48 flex-col gap-2 overflow-hidden rounded-lg border bg-muted/50 p-3 text-left hover:bg-surface-hover',
                selected?.key === archetype.key && 'border-primary',
              )}
              onClick={() => setSelected({ key: archetype.key, entity: archetype.example })}
            >
              <span className="text-2xl font-semibold tabular-nums">{archetype.count}</span>
              <span className="flex max-w-full flex-wrap gap-1">
                {list.slice(0, MAX_CHIPS).map((type) => (
                  <span
                    key={type}
                    title={type}
                    className="max-w-full truncate rounded-sm bg-accent px-1.5 py-0.5 font-mono text-[11px]"
                  >
                    {shortName(registry, type)}
                  </span>
                ))}
                {list.length > MAX_CHIPS && (
                  <span className="px-1 py-0.5 font-mono text-[11px] text-text-tertiary">
                    +{list.length - MAX_CHIPS}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </Console>
  )
}
