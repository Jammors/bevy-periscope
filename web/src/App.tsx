import { useState } from 'react'
import type { Connection } from '@/brp/world'
import { Connect } from '@/views/Connect'
import { Workspace } from '@/views/Workspace'

export default function App() {
  const [connection, setConnection] = useState<Connection>()

  return connection ? (
    <Workspace connection={connection} onDisconnect={() => setConnection(undefined)} />
  ) : (
    <Connect onConnected={setConnection} />
  )
}
