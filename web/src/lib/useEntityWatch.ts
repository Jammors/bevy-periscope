import { useEffect, useRef, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import type { Connection, EntityId } from '@/brp/world'

/** Watched values change every frame, so the page redraws at this pace instead. */
const FLUSH_MS = 100

const WATCH_VALUES = 'world.get_components+watch'
const WATCH_LIST = 'world.list_components+watch'

/** Tied to what was watched, so nothing carries over to another entity or a restarted app. */
type Changed = { client: BrpClient; entity: EntityId; values: Record<string, unknown> }

type ValueChange = { components: Record<string, unknown>; removed: string[] }

type ListChange = { added: string[]; removed: string[] }

type WatchOptions = {
  connection: Connection
  entity: EntityId
  /** The components to follow, once the entity has loaded. */
  components: string[] | undefined
  /** Every component it had when loaded, including those that can't be read. */
  present: string[] | undefined
  active: boolean
  /** Called when a component is added or removed, or the entity stops existing. */
  onStructureChange: () => void
}

function isCurrent(changed: Changed | undefined, client: BrpClient, entity: EntityId) {
  return changed?.client === client && changed.entity === entity
}

/**
 * Follows one entity while `active`, returning the values that changed since it
 * loaded. A watch holds a connection open, and browsers allow about six per server,
 * so hidden views must not watch.
 */
export function useEntityWatch({
  connection,
  entity,
  components,
  present,
  active,
  onStructureChange,
}: WatchOptions) {
  const { client, methods } = connection
  const [changed, setChanged] = useState<Changed>()
  const notify = useRef(onStructureChange)
  const watchValues = active && methods.has(WATCH_VALUES) && components !== undefined
  // Joined so a reload that finds the same components doesn't restart the watch.
  const list = components?.join('\n')
  const watchList = active && methods.has(WATCH_LIST) && present !== undefined
  const known = present?.join('\n')

  useEffect(() => {
    notify.current = onStructureChange
  })

  useEffect(() => {
    if (!watchValues || list === undefined) {
      return
    }
    const stop = new AbortController()
    let pending: Record<string, unknown> = {}
    const flush = setInterval(() => {
      if (Object.keys(pending).length > 0) {
        const values = pending
        pending = {}
        setChanged((previous) => ({
          client,
          entity,
          values: { ...(isCurrent(previous, client, entity) ? previous?.values : {}), ...values },
        }))
      }
    }, FLUSH_MS)

    const params = { entity, components: list.split('\n') }
    client
      .watch<ValueChange>(
        WATCH_VALUES,
        params,
        ({ components: values, removed }) => {
          pending = { ...pending, ...values }
          if (removed.length > 0) {
            notify.current()
          }
        },
        stop.signal,
      )
      // A failed watch means the entity is gone or the app stopped. A reload shows
      // the first, and reconnecting starts a new watch for the second.
      .catch(() => {
        if (!stop.signal.aborted) {
          notify.current()
        }
      })

    return () => {
      stop.abort()
      clearInterval(flush)
    }
  }, [client, entity, list, watchValues])

  // Values don't report a component the entity gains, so its list is watched apart.
  useEffect(() => {
    if (!watchList || known === undefined) {
      return
    }
    const stop = new AbortController()
    const had = new Set(known.split('\n'))
    client
      .watch<ListChange>(
        WATCH_LIST,
        { entity },
        ({ added, removed }) => {
          // Changes from just before it loaded can come through first, and are already shown.
          if (added.some((typePath) => !had.has(typePath)) || removed.some((typePath) => had.has(typePath))) {
            notify.current()
          }
        },
        stop.signal,
      )
      .catch(() => {
        if (!stop.signal.aborted) {
          notify.current()
        }
      })
    return () => stop.abort()
  }, [client, entity, known, watchList])

  return {
    live: watchValues,
    values: isCurrent(changed, client, entity) ? changed?.values : undefined,
  }
}
