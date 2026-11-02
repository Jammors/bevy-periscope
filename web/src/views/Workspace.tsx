import { useState } from 'react'
import type { Connection } from '@/brp/world'
import { Eyebrow, Pill } from '@/components/Console'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { WorldChangesProvider } from '@/lib/worldChanges'
import { Entities } from '@/views/Entities'
import { MapView } from '@/views/map/MapView'
import { QueryView } from '@/views/QueryView'
import { Resources } from '@/views/Resources'

type WorkspaceProps = { connection: Connection; onDisconnect: () => void }

const VIEWS = [
  { value: 'map', label: 'Map', title: 'How your world fits together.' },
  { value: 'entities', label: 'Entities', title: 'Every entity, as it runs.' },
  { value: 'resources', label: 'Resources', title: 'The state your systems share.' },
  { value: 'query', label: 'Query', title: 'Ask the world a question.' },
]

export function Workspace({ connection, onDisconnect }: WorkspaceProps) {
  const [tab, setTab] = useState('map')
  const view = VIEWS.find(({ value }) => value === tab)

  return (
    <WorldChangesProvider>
    <Tabs value={tab} onValueChange={setTab} className="min-h-svh gap-0">
      <header className="border-b">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 md:px-8">
          <h1 className="text-lg font-semibold tracking-tight">Bevy Periscope</h1>
          <TabsList
            variant="line"
            className="order-last h-auto! w-full justify-start gap-1 p-0 md:order-none md:w-auto md:flex-1 md:justify-center"
          >
            {VIEWS.map(({ value, label }) => (
              <TabsTrigger
                key={value}
                value={value}
                className="h-9 flex-none rounded-md px-3 text-[15px] text-text-secondary after:hidden hover:text-foreground data-active:text-foreground dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent data-active:bg-accent!"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="ml-auto flex items-center gap-3 md:ml-0">
            <Pill live>CONNECTED</Pill>
            <Button variant="outline" onClick={onDisconnect}>
              Disconnect
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-8 md:px-8">
        <div className="mb-6 flex flex-col gap-3">
          <Eyebrow>{connection.url.replace(/^https?:\/\//, '')}</Eyebrow>
          <h2 className="text-[32px]/[1.08] font-semibold tracking-[-0.03em] md:text-[44px]/[1.08]">
            {view?.title}
          </h2>
        </div>
        <TabsContent value="map" keepMounted>
          <MapView connection={connection} active={tab === 'map'} />
        </TabsContent>
        <TabsContent value="entities" keepMounted>
          <Entities connection={connection} active={tab === 'entities'} />
        </TabsContent>
        <TabsContent value="resources" keepMounted>
          <Resources connection={connection} />
        </TabsContent>
        <TabsContent value="query" keepMounted>
          <QueryView connection={connection} active={tab === 'query'} />
        </TabsContent>
      </main>
    </Tabs>
    </WorldChangesProvider>
  )
}
