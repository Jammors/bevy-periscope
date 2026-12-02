import { useState } from 'react'
import type { Connection } from '@/brp/world'
import { FullscreenProvider } from '@/lib/fullscreen'
import { SCHEDULE_GRAPH } from '@/map/dataflow'
import { DataFlowMap } from '@/views/map/DataFlowMap'

type SystemsViewProps = { connection: Connection; active: boolean }

/**
 * The app's systems, and the data each reads and writes. Loads the first time it's opened,
 * like the Visualize views, and explains itself when the app's BRP can't describe schedules.
 */
export function SystemsView({ connection, active }: SystemsViewProps) {
  const [opened, setOpened] = useState(active)
  if (active && !opened) {
    setOpened(true)
  }

  if (!connection.methods.has(SCHEDULE_GRAPH)) {
    return (
      <p className="text-sm text-text-secondary">
        This app's BRP doesn't offer <code className="font-mono">{SCHEDULE_GRAPH}</code>, so Periscope can't see its
        systems.
      </p>
    )
  }
  return opened ? (
    <FullscreenProvider active={active}>
      <DataFlowMap
        connection={connection}
        active={active}
        switcher={<span className="text-[15px] font-semibold">Data flow</span>}
      />
    </FullscreenProvider>
  ) : null
}
