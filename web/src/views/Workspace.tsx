import { useState } from 'react'
import { Keyboard } from 'lucide-react'
import type { Connection } from '@/brp/world'
import { Eyebrow, Pill } from '@/components/Console'
import { ShortcutsDialog } from '@/components/ShortcutsDialog'
import { ThemeToggle } from '@/components/ThemeToggle'
import { WatchPanel } from '@/components/WatchPanel'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useShortcuts } from '@/lib/shortcuts'
import { useHeartbeat } from '@/lib/useHeartbeat'
import { WatchListProvider } from '@/lib/watchList'
import { WorldChangesProvider } from '@/lib/worldChanges'
import { Entities } from '@/views/Entities'
import { MapView } from '@/views/map/MapView'
import { QueryView } from '@/views/QueryView'
import { Resources } from '@/views/Resources'

type WorkspaceProps = {
  connection: Connection
  onReconnected: (next: Connection) => void
  onDisconnect: () => void
}

// Uses most of a big screen without stretching past what's comfortable to read.
const PAGE_WIDTH = 'mx-auto w-full max-w-[max(80rem,80vw)]'

const VIEWS = [
  { value: 'map', label: 'Map', title: 'How your world fits together.' },
  { value: 'entities', label: 'Entities', title: 'Every entity, as it runs.' },
  { value: 'resources', label: 'Resources', title: 'The state your systems share.' },
  { value: 'query', label: 'Query', title: 'Ask the world a question.' },
]

export function Workspace({ connection, onReconnected, onDisconnect }: WorkspaceProps) {
  const [tab, setTab] = useState('map')
  const lost = useHeartbeat(connection, onReconnected)
  const view = VIEWS.find(({ value }) => value === tab)
  // Nothing should poll or watch an app that has gone.
  const isActive = (value: string) => tab === value && !lost
  const [showShortcuts, setShowShortcuts] = useState(false)
  // 1 to 4 pick the tabs in the order they're shown.
  useShortcuts(
    {
      '?': () => setShowShortcuts(true),
      ...Object.fromEntries(VIEWS.map(({ value }, i) => [String(i + 1), () => setTab(value)])),
    },
    true,
  )

  return (
    <WorldChangesProvider>
    <WatchListProvider url={connection.url}>
    <Tabs value={tab} onValueChange={setTab} className="min-h-svh gap-0">
      <header className="border-b">
        <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 md:px-8 ${PAGE_WIDTH}`}>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <img src="/logo.png" alt="" className="size-7" />
            Bevy Periscope
          </h1>
          <TabsList
            variant="line"
            className="order-last h-auto! w-full justify-start gap-1 p-0 md:order-none md:w-auto md:flex-1 md:justify-center"
          >
            {VIEWS.map(({ value, label }) => (
              <TabsTrigger
                key={value}
                value={value}
                className="h-9 flex-none rounded-md px-3 text-[15px] text-text-secondary after:hidden hover:bg-surface-hover hover:text-foreground data-active:text-foreground dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent data-active:bg-accent!"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="ml-auto flex items-center gap-3 md:ml-0">
            {lost ? <Pill>RECONNECTING</Pill> : <Pill live>CONNECTED</Pill>}
            <Button
              variant="outline"
              size="icon-lg"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              onClick={() => setShowShortcuts(true)}
            >
              <Keyboard />
            </Button>
            <ThemeToggle />
            <Button variant="outline" onClick={onDisconnect}>
              Disconnect
            </Button>
          </div>
        </div>
      </header>

      {lost && (
        <p
          role="status"
          className="border-b bg-warning-subtle px-4 py-2 text-center text-sm text-warning md:px-8"
        >
          Lost contact with the app. This page shows its last known state, and will reload when
          the app comes back.
        </p>
      )}

      {/* Above every tab, so pinned values stay in view while moving around. */}
      <WatchPanel
        connection={connection}
        active={!lost}
        className={`px-4 pt-6 md:px-8 ${PAGE_WIDTH}`}
      />

      <main className={`min-w-0 flex-1 px-4 py-8 md:px-8 ${PAGE_WIDTH}`}>
        <div className="mb-6 flex flex-col gap-3">
          <Eyebrow>{connection.url.replace(/^https?:\/\//, '')}</Eyebrow>
          <h2 className="text-[32px]/[1.08] font-semibold tracking-[-0.03em] md:text-[44px]/[1.08]">
            {view?.title}
          </h2>
        </div>
        <TabsContent value="map" keepMounted>
          <MapView connection={connection} active={isActive('map')} />
        </TabsContent>
        <TabsContent value="entities" keepMounted>
          <Entities connection={connection} active={isActive('entities')} />
        </TabsContent>
        <TabsContent value="resources" keepMounted>
          <Resources connection={connection} active={isActive('resources')} />
        </TabsContent>
        <TabsContent value="query" keepMounted>
          <QueryView connection={connection} active={isActive('query')} />
        </TabsContent>
      </main>
      <ShortcutsDialog open={showShortcuts} onOpenChange={setShowShortcuts} />
    </Tabs>
    </WatchListProvider>
    </WorldChangesProvider>
  )
}
