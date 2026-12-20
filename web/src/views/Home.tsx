import { Fragment, type ReactNode, useCallback } from 'react'
import { Bookmark, ChevronRight, Database, Search } from 'lucide-react'
import type { BrpClient } from '@/brp/client'
import type { Connection } from '@/brp/world'
import { Console, Tag } from '@/components/Console'
import { Hint } from '@/components/Hint'
import { TypeButton } from '@/components/TypeButton'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Kbd } from '@/components/ui/kbd'
import { FEATURE_METHODS, loadOverview, type Overview } from '@/lib/overview'
import { useRoute } from '@/lib/route'
import { useSavedQueries } from '@/lib/savedQueries'
import { PALETTE_KEY, useShortcuts } from '@/lib/shortcuts'
import { useLoad } from '@/lib/useLoad'
import { useRefreshOnChange } from '@/lib/worldChanges'
import { encodeQuery, entitiesWith } from '@/query/model'
import { canSerialize, shortName } from '@/schema/registry'
import { LoadingPanel, LoadingText, Spinner } from '@/components/Loading'
import { loadUnregisteredOwnTypes, SCHEDULE_GRAPH, type UnregisteredType } from '@/map/dataflow'
import type { Registry } from '@/schema/registry'

/** How many unregistered types are named before the rest are counted. */
const NAMED_UNREGISTERED = 8

// Home reads afresh on each visit, but schedules rarely change, so each connection reads them once.
const unregisteredCache = new WeakMap<BrpClient, Promise<UnregisteredType[]>>()

function unregisteredTypes(client: BrpClient, registry: Registry) {
  let found = unregisteredCache.get(client)
  if (!found) {
    found = loadUnregisteredOwnTypes(client, registry)
    // A failed read is tried again next visit, rather than remembered.
    found.catch(() => unregisteredCache.delete(client))
    unregisteredCache.set(client, found)
  }
  return found
}

/** A section of the page: a heading with a count, then its list. */
function Panel({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <Card role="region" aria-label={title} className="gap-0 rounded-2xl py-0">
      <CardHeader className="border-b px-5 py-4">
        <CardTitle role="heading" aria-level={3} className="flex items-baseline gap-2 text-[15px] font-semibold">
          {title}
          {count !== undefined && <span className="font-mono text-xs font-normal text-text-tertiary">{count}</span>}
        </CardTitle>
      </CardHeader>
      {children}
    </Card>
  )
}

type HomeProps = {
  connection: Connection
  active: boolean
  /** Opens the Ctrl+K palette. */
  onSearch: () => void
}

/**
 * What's in the connected app, and where to go from here: your components with how many
 * entities have each, your resources, saved queries with their matches, and anything the
 * app's BRP doesn't offer. Every row opens what it names.
 */
export function Home({ connection, active, onSearch }: HomeProps) {
  const { client, registry, methods, url } = connection
  const { go } = useRoute()
  const saved = useSavedQueries()
  const load = useCallback(
    (report: (partial: Overview) => void) => loadOverview(client, registry, saved.items, report),
    [client, registry, saved.items],
  )
  const overview = useLoad(load)
  const loadUnregistered = useCallback(
    async () => (methods.has(SCHEDULE_GRAPH) ? unregisteredTypes(client, registry) : []),
    [client, registry, methods],
  )
  const unregistered = useLoad(loadUnregistered).data ?? []
  useRefreshOnChange(overview.reload, active)
  useShortcuts({ r: overview.reload }, active)

  const data = overview.data
  const most = Math.max(1, ...(data?.components.map(({ count }) => count ?? 0) ?? []))
  const missing = FEATURE_METHODS.filter(({ method }) => !methods.has(method))
  const openQuery = (q: string) => go('query', { q })

  return (
    <div className="flex flex-col gap-6">
      {/* Looks like a search field, and opens the palette, which searches everything. */}
      <button
        type="button"
        onClick={onSearch}
        className="mx-auto flex h-14 w-full max-w-2xl items-center gap-3 rounded-xl border bg-card px-4 text-left text-text-tertiary shadow-xs transition-colors hover:border-border-strong hover:bg-surface-hover"
      >
        <Search aria-hidden className="size-5 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-base">Search entities, resources, components and commands…</span>
        <Kbd>{PALETTE_KEY}</Kbd>
      </button>

      {overview.status === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          {overview.error}
        </p>
      )}

      <Console
        header={
          <>
            <span className="font-mono text-[15px] font-semibold">{url.replace(/^https?:\/\//, '')}</span>
            <p className="flex-1 text-[13px] text-text-secondary">
              Since {new Date(connection.connectedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              {data?.complete ? ` · read in ${Math.round(data.durationMs)}ms` : (
                <>
                  {' · '}
                  <LoadingText>Reading…</LoadingText>
                </>
              )}
            </p>
            <Button variant="outline" size="sm" onClick={overview.reload}>
              Refresh
            </Button>
          </>
        }
        stats={[
          { label: 'Your entities', value: data?.yours ?? '…' },
          { label: "Bevy's entities", value: data?.bevys ?? '…', note: 'resources, systems, observers' },
          { label: 'Resources', value: data?.resourceCount ?? '…', note: data?.resources && `${data.resources.length} yours` },
          { label: 'Registered types', value: Object.keys(registry).length },
        ]}
      >
        {null}
      </Console>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Your components" count={data?.components.length}>
          {data === undefined ? (
            <LoadingPanel label="Counting your components…" className="h-48" />
          ) : data.components.length === 0 ? (
            <p className="p-5 text-sm text-text-secondary">
              Components from your own crates show here once they're registered for reflection.
            </p>
          ) : (
            <ul className="flex flex-col p-2">
              {data.components.map(({ typePath, name, crate, count }) => (
                // The type button sits beside the row's own, since a button can't hold another.
                <li key={typePath} className="flex items-center gap-1">
                  <Hint text={`Query the entities with ${name}`}>
                    <button
                      type="button"
                      className="group relative flex w-full items-center gap-3 overflow-hidden rounded-lg px-3 py-2 text-left hover:bg-surface-hover"
                      onClick={() => openQuery(encodeQuery(entitiesWith(typePath)))}
                    >
                      {/* A bar for how many have it, against the most used, so outliers stand out. */}
                      <span
                        aria-hidden
                        className="absolute inset-y-1 left-0 rounded-r-md bg-primary/10 transition-[width] duration-500"
                        style={{ width: `${((count ?? 0) / most) * 100}%` }}
                      />
                      <span className="relative min-w-0 truncate text-sm font-medium">{name}</span>
                      <span className="relative hidden truncate font-mono text-xs text-text-tertiary sm:inline">{crate}</span>
                      <span
                        className={`relative ml-auto font-mono text-sm tabular-nums ${count === 0 ? 'text-text-tertiary' : ''}`}
                      >
                        {count === undefined ? <Spinner className="inline" /> : count.toLocaleString()}
                      </span>
                      <ChevronRight aria-hidden className="relative size-4 shrink-0 text-text-tertiary opacity-0 group-hover:opacity-100" />
                    </button>
                  </Hint>
                  <TypeButton typePath={typePath} name={name} />
                </li>
              ))}
            </ul>
          )}
          <UnregisteredNote types={unregistered} />
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Saved queries" count={saved.items.length}>
            {saved.items.length === 0 ? (
              <p className="p-5 text-sm text-text-secondary">
                Save a query on the Query tab to run it from here.
              </p>
            ) : (
              <ul className="flex flex-col p-2">
                {saved.items.map(({ name, query }) => {
                  const count = data?.savedCounts?.[name]
                  return (
                    <li key={name}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-surface-hover"
                        onClick={() => openQuery(encodeQuery(query))}
                      >
                        <Bookmark aria-hidden className="size-4 shrink-0 text-primary" />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
                        <span className="font-mono text-xs text-text-tertiary tabular-nums">
                          {data?.savedCounts === undefined
                            ? '…'
                            : count === undefined
                              ? 'run to count'
                              : `${count.toLocaleString()} ${count === 1 ? 'match' : 'matches'}`}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Your resources" count={data?.resources?.length}>
            {data?.resources === undefined ? (
              <p className="p-5 text-sm text-text-secondary">Reading…</p>
            ) : data.resources.length === 0 ? (
              <p className="p-5 text-sm text-text-secondary">
                Resources from your own crates show here once they're in the world and registered for reflection.
              </p>
            ) : (
              <ul className="flex flex-col p-2">
                {data.resources.map((typePath) => (
                  <li key={typePath} className="flex items-center gap-1">
                    <button
                      type="button"
                      title={typePath}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-surface-hover"
                      onClick={() => go('resources', { resource: typePath })}
                    >
                      <Database aria-hidden className="size-4 shrink-0 text-text-tertiary" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{shortName(registry, typePath)}</span>
                      {!canSerialize(registry, typePath) && <Tag alert>OPAQUE</Tag>}
                    </button>
                    <TypeButton typePath={typePath} name={shortName(registry, typePath)} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {missing.length > 0 && (
            <Panel title="Not available in this app" count={missing.length}>
              <p className="px-5 pt-4 text-[13px] text-text-secondary">
                The app's BRP doesn't offer these methods, so Periscope hides what needs them.
              </p>
              <ul className="flex flex-col gap-2 px-5 py-4">
                {missing.map(({ method, feature }) => (
                  <li key={method} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    {feature}
                    <code className="font-mono text-xs text-text-tertiary">{method}</code>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  )
}

/** Names the app's own types that systems use but BRP can't see, and how to make it see them. */
function UnregisteredNote({ types }: { types: UnregisteredType[] }) {
  if (types.length === 0) {
    return null
  }
  const named = types.slice(0, NAMED_UNREGISTERED)
  const more = types.length - named.length
  const one = types.length === 1
  return (
    <div className="border-t px-5 py-4 text-sm text-text-secondary">
      <p>
        {types.length} of your {one ? 'types isn\'t' : 'types aren\'t'} registered for reflection, so BRP can't see{' '}
        {one ? 'it' : 'them'}:{' '}
        {named.map(({ typePath, name }, i) => (
          <Fragment key={typePath}>
            {i > 0 && (i === named.length - 1 && more === 0 ? ' and ' : ', ')}
            <code title={typePath} className="font-mono text-[13px] text-foreground">
              {name}
            </code>
          </Fragment>
        ))}
        {more > 0 && ` and ${more} more`}.
      </p>
      <p className="mt-1.5 text-xs text-text-tertiary">
        Your systems use {one ? 'it' : 'them'}, but Periscope can only show types that derive <code className="font-mono">Reflect</code>{' '}
        with <code className="font-mono">#[reflect(Component)]</code> or <code className="font-mono">#[reflect(Resource)]</code>.
      </p>
    </div>
  )
}
