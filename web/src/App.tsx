import { useState } from 'react'
import type { Connection } from '@/brp/world'
import { forgetUrl, saveUrl } from '@/lib/savedConnection'
import { Connect } from '@/views/Connect'
import { Workspace } from '@/views/Workspace'

export default function App() {
  const [connection, setConnection] = useState<Connection>()

  function handleConnected(next: Connection) {
    saveUrl(next.url)
    setConnection(next)
  }

  function handleDisconnect() {
    forgetUrl()
    setConnection(undefined)
  }

  return connection ? (
    <Workspace
      connection={connection}
      onReconnected={setConnection}
      onDisconnect={handleDisconnect}
    />
  ) : (
    <Connect onConnected={handleConnected} />
  )
}
