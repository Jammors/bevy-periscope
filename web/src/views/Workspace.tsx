import type { Connection } from '@/brp/world'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Entities } from '@/views/Entities'
import { Resources } from '@/views/Resources'

type WorkspaceProps = { connection: Connection; onDisconnect: () => void }

export function Workspace({ connection, onDisconnect }: WorkspaceProps) {
  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col gap-4 p-4">
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="font-heading font-medium">Bevy Periscope</h1>
          <p className="truncate text-sm text-muted-foreground">{connection.url}</p>
        </div>
        <Button variant="outline" size="sm" onClick={onDisconnect}>
          Disconnect
        </Button>
      </header>
      <Tabs defaultValue="entities">
        <TabsList>
          <TabsTrigger value="entities">Entities</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
        </TabsList>
        <TabsContent value="entities" keepMounted>
          <Entities connection={connection} />
        </TabsContent>
        <TabsContent value="resources" keepMounted>
          <Resources connection={connection} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
