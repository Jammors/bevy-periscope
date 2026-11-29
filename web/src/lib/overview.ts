import type { BrpClient } from '@/brp/client'
import { countEntities, findResources, type QueryRow } from '@/brp/world'
import type { SavedQuery } from '@/lib/savedQueries'
import { needsAllValues } from '@/query/model'
import { listMatches } from '@/query/run'
import { componentTypes, isEngineCrate, type Registry } from '@/schema/registry'

/** `count` is undefined until that component's query has answered. */
export type ComponentCount = { typePath: string; name: string; crate: string; count?: number }

/**
 * What Home shows. Each part arrives on its own, so a part that hasn't yet is undefined
 * until `complete`.
 */
export type Overview = {
  yours?: number
  bevys?: number
  /** Your components, by name while they're counted, then the most used first. */
  components: ComponentCount[]
  /** Resources from your own crates that are in the world. */
  resources?: string[]
  /** Every resource in the world, Bevy's too. */
  resourceCount?: number
  /** Matches for each saved query, or undefined for one that filters or sorts on values. */
  savedCounts?: Record<string, number | undefined>
  complete: boolean
  durationMs: number
}

function crateOf(registry: Registry, typePath: string) {
  return registry[typePath]?.crateName ?? typePath.split('::')[0]
}

/** Whether a type comes from the app's own crates, rather than Bevy's. */
export function isOwnType(registry: Registry, typePath: string) {
  return !isEngineCrate(crateOf(registry, typePath))
}

/**
 * How many component counts to send at once. BRP answers all the waiting ones in one frame,
 * and each costs about as much as the entities it returns. At 50,000 entities, all at once
 * paused the app for 240ms, and three at a time for 100ms, in the same time overall. A small
 * world sends them all at once, since waiting a frame for each few would only be slower.
 */
export function countsInFlight(entities: number) {
  return Math.max(3, Math.floor(150_000 / Math.max(entities, 1)))
}

/**
 * Reads what the home page shows. Components are counted with one query each, which
 * returns only entity IDs, so it stays cheap on a big world. Saved queries are counted
 * only if they check presence alone, since one on values must read every value.
 */
export async function loadOverview(
  client: BrpClient,
  registry: Registry,
  saved: SavedQuery[],
  onProgress?: (partial: Overview) => void,
): Promise<Overview> {
  const started = performance.now()
  const own = componentTypes(registry).filter(({ typePath }) => isOwnType(registry, typePath))
  const countable = saved.filter(({ query }) => !needsAllValues(query))
  const overview: Overview = {
    components: own.map(({ typePath, shortPath }) => ({
      typePath,
      name: shortPath,
      crate: crateOf(registry, typePath),
    })),
    complete: false,
    durationMs: 0,
  }
  // Each part is shown as it arrives, rather than when the slowest has.
  const report = () => onProgress?.({ ...overview, durationMs: performance.now() - started })

  // The counts wait for the totals. BRP answers every request waiting in a frame within that
  // frame, so sent together, the totals came back no sooner than the last count.
  await Promise.all([
    countEntities(client, registry).then(({ total, engine }) => {
      overview.yours = total - engine
      overview.bevys = engine
      report()
    }),
    findResources(client).then(({ present }) => {
      overview.resources = present.filter((typePath) => isOwnType(registry, typePath))
      overview.resourceCount = present.length
      report()
    }),
  ])
  await Promise.all([
    client.callAll<QueryRow[]>(
      'world.query',
      own.map(({ typePath }) => ({ data: {}, filter: { with: [typePath] } })),
      (result, i) => {
        overview.components = overview.components.with(i, {
          ...overview.components[i],
          count: result.ok ? result.value.length : 0,
        })
        report()
      },
      countsInFlight((overview.yours ?? 0) + (overview.bevys ?? 0)),
    ),
    Promise.all(countable.map(({ query }) => listMatches(client, query).catch(() => undefined))).then(
      (lists) => {
        overview.savedCounts = Object.fromEntries(countable.map(({ name }, i) => [name, lists[i]?.rows.length]))
      },
    ),
  ])

  return {
    ...overview,
    components: overview.components.toSorted(
      (a, b) => (b.count ?? 0) - (a.count ?? 0) || a.name.localeCompare(b.name),
    ),
    complete: true,
    durationMs: performance.now() - started,
  }
}

/** Features that need a BRP method the app may not offer, so a missing one can be explained. */
export const FEATURE_METHODS: { method: string; feature: string }[] = [
  { method: 'schedule.graph', feature: 'The Systems tab' },
  { method: 'world.get_components+watch', feature: 'Live updates in the inspector' },
  { method: 'world.list_components+watch', feature: 'Showing added and removed components live' },
  { method: 'world.observe+watch', feature: 'Watching events' },
  { method: 'world.trigger_event', feature: 'Triggering events' },
  { method: 'world.write_message', feature: 'Writing messages' },
  { method: 'world.mutate_components', feature: 'Editing components' },
  { method: 'world.insert_components', feature: 'Adding components' },
  { method: 'world.remove_components', feature: 'Removing components' },
  { method: 'world.mutate_resources', feature: 'Editing resources' },
  { method: 'world.insert_resources', feature: 'Adding resources' },
  { method: 'world.remove_resources', feature: 'Removing resources' },
  { method: 'world.spawn_entity', feature: 'Spawning, duplicating and pasting entities' },
  { method: 'world.despawn_entity', feature: 'Despawning entities' },
]
