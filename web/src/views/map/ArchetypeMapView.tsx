import { type ReactNode, useCallback, useMemo, useState } from 'react'
import type { Connection } from '@/brp/world'
import { Console, CONSOLE_BODY } from '@/components/Console'
import { DetailsSidebar } from '@/components/DetailsSidebar'
import { Hint } from '@/components/Hint'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useRoute } from '@/lib/route'
import { useLoad } from '@/lib/useLoad'
import { cn } from '@/lib/utils'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { type Archetype, type ArchetypeMap, listArchetypes } from '@/map/archetypes'
import { EMPTY_QUERY, encodeQuery } from '@/query/model'
import { isEngineCrate, type Registry, shortName } from '@/schema/registry'
import { LoadingPanel, LoadingText } from '@/components/Loading'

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

type ArchetypeDetailsProps = {
  archetype: Archetype
  exact: boolean
  registry: Registry
  onQuery: () => void
  onOpenType: (typePath: string) => void
}

/** How many entities share an archetype, and its components, the app's own first. */
function ArchetypeDetails({ archetype, exact, registry, onQuery, onOpenType }: ArchetypeDetailsProps) {
  const own = archetype.components.filter(isUserComponent)
  const engine = archetype.components.filter((type) => !isUserComponent(type))
  const list = (types: string[], label: string) =>
    types.length > 0 && (
      <div className="flex flex-col gap-1.5">
        <p className="font-mono text-[11px] tracking-[0.08em] text-text-tertiary uppercase">
          {label} · {types.length}
        </p>
        <ul aria-label={label} className="flex flex-wrap gap-1">
          {types.map((type) => (
            <li key={type} className="max-w-full">
              {/* Opens the type's page, for its fields and the systems that use it. */}
              <Hint text={`${type}: open its page`}>
                <Badge
                  variant="secondary"
                  render={<button type="button" onClick={() => onOpenType(type)} />}
                  className="max-w-full rounded-sm bg-accent px-1.5 font-mono text-[11px] text-foreground hover:bg-surface-hover hover:text-primary"
                >
                  <span className="truncate">{shortName(registry, type)}</span>
                </Badge>
              </Hint>
            </li>
          ))}
        </ul>
      </div>
    )
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <p>
          <span className="text-2xl font-semibold tabular-nums">{archetype.count}</span>{' '}
          <span className="text-sm text-text-secondary">
            {archetype.count === 1 ? 'entity' : 'entities'}
            {exact ? '' : ', estimated'}
          </span>
        </p>
        {/* Entities with more components match too, since a query can't say "nothing else". */}
        <div>
          <Hint text="Entities with more components match too">
            <Button variant="outline" size="xs" onClick={onQuery}>
              Query these
            </Button>
          </Hint>
        </div>
      </div>
      {list(own, 'Yours')}
      {list(engine, 'Bevy')}
    </div>
  )
}

export function ArchetypeMapView({ connection, switcher, active }: MapViewProps) {
  const { client, registry } = connection
  const load = useCallback(
    (report: (partial: ArchetypeMap) => void) => listArchetypes(client, report),
    [client],
  )
  const map = useLoad(load)
  useRefreshOnChange(map.reload, active, WATCHED_TYPES)
  const { go } = useRoute()
  const [selectedKey, setSelectedKey] = useState<string>()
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
  // Found again after a reload, by its set of components, or gone if no entity has it now.
  const selected = data?.archetypes.find(({ key }) => key === selectedKey)
  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {!data
              ? <LoadingText />
              : !data.complete
                ? <LoadingText>{`${data.archetypes.length} archetypes so far, sampled ${data.sampled} of ${data.planned} entities…`}</LoadingText>
                : `${data.archetypes.length} archetypes${data.exact ? '' : `, estimated from ${data.sampled} of ${data.total} entities`}`}
          </p>
          <Button variant="outline" size="sm" onClick={map.reload}>
            Refresh
          </Button>
        </>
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
      <div className={cn('flex', CONSOLE_BODY)}>
      {!data && <LoadingPanel label="Listing entities to sample…" className="min-w-0 flex-1" />}
      <div hidden={!data} className="flex min-w-0 flex-1 flex-wrap content-start gap-2 overflow-auto p-4">
        {data?.archetypes.map((archetype) => {
          const list = chips(archetype)
          return (
            <button
              key={archetype.key}
              type="button"
              aria-pressed={archetype.key === selectedKey}
              // Tile area follows entity count, within a readable range.
              style={{ flexGrow: Math.sqrt(archetype.sampled / largest) * 8 + 1 }}
              className={cn(
                'flex max-w-full min-w-48 flex-col gap-2 overflow-hidden rounded-lg border bg-muted/50 p-3 text-left hover:bg-surface-hover',
                archetype.key === selectedKey && 'border-primary',
              )}
              onClick={() => setSelectedKey(archetype.key)}
            >
              <span className="text-2xl font-semibold tabular-nums">{archetype.count}</span>
              <span className="flex max-w-full flex-wrap gap-1">
                {list.slice(0, MAX_CHIPS).map((type) => (
                  <Badge key={type} variant="secondary" title={type} className="max-w-full rounded-sm bg-accent px-1.5 font-mono text-[11px] text-foreground">
                    <span className="truncate">{shortName(registry, type)}</span>
                  </Badge>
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
      <DetailsSidebar>
        {selected && data ? (
          <ArchetypeDetails
            archetype={selected}
            exact={data.exact}
            registry={registry}
            // On Query, like a component on Home.
            onQuery={() => go('query', { q: encodeQuery({ ...EMPTY_QUERY, with: selected.components }) })}
            onOpenType={(type) => go('types', { type })}
          />
        ) : (
          <p className="p-4 text-sm text-text-secondary">Select an archetype to see its details.</p>
        )}
      </DetailsSidebar>
      </div>
    </Console>
  )
}
