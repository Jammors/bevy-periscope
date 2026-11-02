import { useEffect, useRef, useState } from 'react'
import { createBrpClient } from '@/brp/client'
import { connect, type Connection } from '@/brp/world'

/** Often enough to notice an app restarting, which takes longer than this. */
const HEARTBEAT_MS = 1000

/** A request that was refused means the app is gone. A slow one only means it's busy. */
function isUnreachable(error: unknown) {
  return error instanceof TypeError
}

/**
 * Checks the app is still there. Once it has gone, this keeps trying and hands
 * over a fresh connection when it returns, because a restarted app may have
 * different types. Views reload because the new connection has a new client.
 */
export function useHeartbeat(connection: Connection, onReconnected: (next: Connection) => void) {
  const [lost, setLost] = useState(false)
  const reconnected = useRef(onReconnected)

  useEffect(() => {
    reconnected.current = onReconnected
  })

  useEffect(() => {
    const { client, url } = connection
    let stopped = false
    let down = false
    let timer: ReturnType<typeof setTimeout>

    async function beat() {
      try {
        if (down) {
          const next = await connect(createBrpClient(url), url)
          if (!stopped) {
            setLost(false)
            reconnected.current(next)
          }
          return
        }
        await client.call('rpc.discover')
      } catch (error) {
        if (isUnreachable(error) && !stopped) {
          down = true
          setLost(true)
        }
      }
      if (!stopped) {
        timer = setTimeout(() => void beat(), HEARTBEAT_MS)
      }
    }

    timer = setTimeout(() => void beat(), HEARTBEAT_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [connection])

  return lost
}
