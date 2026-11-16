import type { BrpClient } from '@/brp/client'
import { findResources, listEntities, type QueryRow } from '@/brp/world'
import type { SavedQuery } from '@/lib/savedQueries'
import { needsAllValues } from '@/query/model'
import { listMatches } from '@/query/run'
import { componentTypes, isEngineCrate, type Registry } from '@/schema/registry'

export type ComponentCount = { typePath: string; name: string; crate: string; count: number }

export type Overview = {
  yours: number
  bevys: number
  /** Your components, the most used first. */
  components: ComponentCount[]
  /** Resources from your own crates that are in the world. */
  resources: string[]
  /** Every resource in the world, Bevy's too. */
  resourceCount: number
  /** Matches for each saved query, or undefined for one that filters or sorts on values. */
  savedCounts: Record<string, number | undefined>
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
 * Reads what the home page shows. Components are counted with one query each, which
 * returns only entity IDs, so it stays cheap on a big world. Saved queries are counted
 * only if they check presence alone, since one on values must read every value.
 */
export async function loadOverview(
  client: BrpClient,
  registry: Registry,
  saved: SavedQuery[],
): Promise<Overview> {
  const started = performance.now()
  const own = componentTypes(registry).filter(({ typePath }) => isOwnType(registry, typePath))
  const countable = saved.filter(({ query }) => !needsAllValues(query))

  const [entities, resources, counted, savedLists] = await Promise.all([
    listEntities(client, registry),
    findResources(client),
    client.callAll<QueryRow[]>(
      'world.query',
      own.map(({ typePath }) => ({ data: {}, filter: { with: [typePath] } })),
    ),
    Promise.all(countable.map(({ query }) => listMatches(client, query).catch(() => undefined))),
  ])

  const yours = entities.filter(({ engine }) => engine === undefined).length
  const components = own
    .map(({ typePath, shortPath }, i) => {
      const result = counted[i]
      return {
        typePath,
        name: shortPath,
        crate: crateOf(registry, typePath),
        count: result.ok ? result.value.length : 0,
      }
    })
    .toSorted((a, b) => b.count - a.count || a.name.localeCompare(b.name))

  return {
    yours,
    bevys: entities.length - yours,
    components,
    resources: resources.present.filter((typePath) => isOwnType(registry, typePath)),
    resourceCount: resources.present.length,
    savedCounts: Object.fromEntries(countable.map(({ name }, i) => [name, savedLists[i]?.rows.length])),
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
