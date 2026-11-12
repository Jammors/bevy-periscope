import { useEffect, useRef, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import type { EntityDetails, EntityId } from '@/brp/world'
import { LIVE_MS } from '@/lib/useLive'
import { type WatchItem, watchKey } from '@/lib/watchList'
import { nextPollDelay } from '@/query/run'

export type Reading = { value: unknown; error?: undefined } | { value?: undefined; error: string }

type Watched = { client: BrpClient; readings: Map<string, Reading>; durationMs: number }

/** Reads every watched value once: one request per entity, and one per resource. */
async function readAll(client: BrpClient, items: WatchItem[]) {
  const byEntity = new Map<EntityId, string[]>()
  const resources: string[] = []
  for (const item of items) {
    if (item.kind === 'component') {
      byEntity.set(item.entity, [...(byEntity.get(item.entity) ?? []), item.component])
    } else {
      resources.push(item.resource)
    }
  }
  const entities = [...byEntity]
  const [components, values] = await Promise.all([
    client.callAll<EntityDetails>(
      'world.get_components',
      entities.map(([entity, list]) => ({ entity, components: list })),
    ),
    client.callAll<{ value: unknown }>(
      'world.get_resources',
      resources.map((resource) => ({ resource })),
    ),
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
        const durationMs = performance.now() - started
        if (stopped) {
          return
        }
        setWatched({ client, readings, durationMs })
        timer = setTimeout(() => void poll(), nextPollDelay(LIVE_MS, durationMs))
      } catch {
        // The app has gone. Reconnecting gives a new client, which starts again.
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
