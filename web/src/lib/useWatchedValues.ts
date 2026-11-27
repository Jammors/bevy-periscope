import { useEffect, useRef, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import { type EntityDetails, type EntityId, inspectEntity } from '@/brp/world'
import { LIVE_MS } from '@/lib/useLive'
import { type WatchItem, watchKey } from '@/lib/watchList'
import { nextPollDelay } from '@/query/run'

export type Reading = { value: unknown; error?: undefined } | { value?: undefined; error: string }

type Watched = { client: BrpClient; readings: Map<string, Reading>; durationMs: number }

/** Reads a whole pinned entity, keyed by component. Its unreadable components are left out. */
async function readEntity(client: BrpClient, entity: EntityId): Promise<Reading> {
  try {
    return { value: (await inspectEntity(client, entity)).components }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Reads every watched value once: one request per entity's pinned components,
 * two per pinned entity to list and read its components, and one per resource.
 */
async function readAll(client: BrpClient, items: WatchItem[]) {
  const byEntity = new Map<EntityId, string[]>()
  const wholeEntities: EntityId[] = []
  const resources: string[] = []
  for (const item of items) {
    if (item.kind === 'component') {
      byEntity.set(item.entity, [...(byEntity.get(item.entity) ?? []), item.component])
    } else if (item.kind === 'entity') {
      wholeEntities.push(item.entity)
    } else {
      resources.push(item.resource)
    }
  }
  const entities = [...byEntity]
  const [components, values, whole] = await Promise.all([
    client.callAll<EntityDetails>(
      'world.get_components',
      entities.map(([entity, list]) => ({ entity, components: list })),
    ),
    client.callAll<{ value: unknown }>(
      'world.get_resources',
      resources.map((resource) => ({ resource })),
    ),
    Promise.all(wholeEntities.map((entity) => readEntity(client, entity))),
  ])

  const readings = new Map<string, Reading>()
  entities.forEach(([entity, list], i) => {
    const result = components[i]
    for (const component of list) {
      const key = watchKey({ kind: 'component', entity, component, label: '' })
      if (!result.ok) {
        readings.set(key, { error: result.error.message })
      } else if (component in result.value.components) {
        readings.set(key, { value: result.value.components[component] })
      } else {
        readings.set(key, { error: result.value.errors[component]?.message ?? 'Component removed' })
      }
    }
  })
  resources.forEach((resource, i) => {
    const result = values[i]
    readings.set(
      watchKey({ kind: 'resource', resource, label: '' }),
      result.ok ? { value: result.value.value } : { error: result.error.message },
    )
  })
  wholeEntities.forEach((entity, i) => {
    readings.set(watchKey({ kind: 'entity', entity, label: '' }), whole[i])
  })
  return readings
}

/**
 * Polls the given values about once a second while `active`. Polling, unlike a
 * `+watch` stream, holds no connection open, and browsers allow only about six.
 */
export function useWatchedValues(client: BrpClient, items: WatchItem[], active: boolean) {
  const [watched, setWatched] = useState<Watched>()
  const latest = useRef(items)
  // Joined so a new array with the same values doesn't restart polling.
  const keys = items.map(watchKey).join('\n')

  useEffect(() => {
    latest.current = items
  })

  useEffect(() => {
    if (!active || keys === '') {
      return
    }
    let stopped = false
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      const started = performance.now()
      try {
        const readings = await readAll(client, latest.current)
        if (!stopped) {
          setWatched({ client, readings, durationMs: performance.now() - started })
        }
      } catch {
        // A busy app times out without the heartbeat counting it as gone, so this tries
        // again. One that has gone fails at once, until reconnecting brings a new client.
      }
      if (!stopped) {
        timer = setTimeout(() => void poll(), nextPollDelay(LIVE_MS, performance.now() - started))
      }
    }

    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [active, client, keys])

  // Readings from a previous connection could belong to different entities.
  return watched?.client === client ? watched : undefined
}
