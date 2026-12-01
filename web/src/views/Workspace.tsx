import { useEffect, useState } from 'react'
import { Keyboard, Search, Sparkles, WifiOff } from 'lucide-react'
import type { Connection } from '@/brp/world'
import { AskPanel } from '@/ask/AskPanel'
import { CommandPalette } from '@/components/CommandPalette'
import { Eyebrow, Pill } from '@/components/Console'
import { Hint } from '@/components/Hint'
import { ShortcutsDialog } from '@/components/ShortcutsDialog'
import { ThemeToggle } from '@/components/ThemeToggle'
import { WatchPanel } from '@/components/WatchPanel'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RouteProvider, type Tab, TABS, useRoute } from '@/lib/route'
import { VIEW_GROUPS } from '@/lib/viewGroups'
import { SavedQueriesProvider } from '@/lib/savedQueries'
import { PALETTE_KEY, useShortcuts } from '@/lib/shortcuts'
import { ToastProvider } from '@/lib/toast'
import { useHeartbeat } from '@/lib/useHeartbeat'
import { WatchListProvider } from '@/lib/watchList'
import { cn } from '@/lib/utils'
import { WorldChangesProvider } from '@/lib/worldChanges'
import { Entities } from '@/views/Entities'
import { Home } from '@/views/Home'
import { VisualizeView } from '@/views/map/VisualizeView'
import { QueryView } from '@/views/QueryView'
import { Resources } from '@/views/Resources'
import { SystemsView } from '@/views/SystemsView'
import { EventsView } from '@/views/EventsView'
import { MessagesView } from '@/views/MessagesView'
import { TypesView } from '@/views/TypesView'

type WorkspaceProps = {
  connection: Connection
  onReconnected: (next: Connection) => void
  onDisconnect: () => void
}

// Uses most of a big screen without stretching past what's comfortable to read.
const PAGE_WIDTH = 'mx-auto w-full max-w-[max(80rem,80vw)]'

const VIEWS: { value: Tab; label: string; title: string }[] = [
  { value: 'home', label: 'Home', title: 'Your app at a glance.' },
  { value: 'entities', label: 'Entities', title: 'Every entity, as it runs.' },
  { value: 'resources', label: 'Resources', title: 'The state your systems share.' },
  { value: 'query', label: 'Query', title: 'Ask the world a question.' },
  { value: 'types', label: 'Types', title: 'What each type is, and who uses it.' },
  { value: 'systems', label: 'Systems', title: 'What your systems read and write.' },
  { value: 'events', label: 'Events', title: 'What happens, as it happens.' },
  { value: 'messages', label: 'Messages', title: 'What your systems send each other.' },
  { value: 'visualize', label: 'Visualize', title: 'How your world fits together.' },
]

/** The views and everything they share, with what's open kept in the URL. */
export function Workspace(props: WorkspaceProps) {
  return (
    <RouteProvider>
      <WorldChangesProvider>
        <WatchListProvider url={props.connection.url}>
          <SavedQueriesProvider url={props.connection.url}>
            <ToastProvider>
              <WorkspacePage {...props} />
            </ToastProvider>
          </SavedQueriesProvider>
        </WatchListProvider>
      </WorldChangesProvider>
    </RouteProvider>
  )
}

function WorkspacePage({ connection, onReconnected, onDisconnect }: WorkspaceProps) {
  const { route, go } = useRoute()
  const { tab } = route
  const setTab = (value: string) => {
    const next = TABS.find((candidate) => candidate === value)
    if (next) {
      go(next)
    }
  }
  const lost = useHeartbeat(connection, onReconnected)
  const view = VIEWS.find(({ value }) => value === tab)
  // Nothing should poll or watch an app that has gone.
  const isActive = (value: string) => tab === value && !lost
  // Each tab loads the first time it's opened, then stays mounted to keep its place. Loading
  // them all at connect made the open one wait behind the rest, and stalled big apps.
  const [opened, setOpened] = useState<Tab[]>([tab])
  if (!opened.includes(tab)) {
    setOpened([...opened, tab])
  }
  const keep = (value: Tab) => opened.includes(value)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showAsk, setShowAsk] = useState(false)
  const [showPalette, setShowPalette] = useState(false)
  // Ctrl+K or ⌘K, even from a search field, the way most apps open a palette.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault()
        setShowPalette((open) => !open)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])
  useShortcuts(
    {
      '?': () => setShowShortcuts(true),
      a: () => setShowAsk((shown) => !shown),
      // Home is 0, then the rest 1 to 8 in the order the header shows them.
      ...Object.fromEntries(TABS.map((value, i) => [String(i), () => go(value)])),
    },
    true,
  )

  return (
    // The Watch sidebar on the left, then the page, which narrows when the sidebar opens.
    <div className="group/page flex min-h-svh">
      <WatchPanel connection={connection} active={!lost} />
      <Tabs value={tab} onValueChange={setTab} className="min-h-svh min-w-0 flex-1 gap-0">
        <header className="border-b">
          <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 md:px-8 ${PAGE_WIDTH}`}>
            <h1 className="text-lg font-semibold tracking-tight">
              {/* A real link, so it can open in a new tab, but handled here to keep every tab's place. */}
              <Hint text="Home (0)">
                <a
                  href="#/home"
                  className="-m-1 flex items-center gap-2 rounded-md p-1 hover:bg-surface-hover"
                  onClick={(event) => {
                    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) {
                      event.preventDefault()
                      go('home')
                    }
                  }}
                >
                  <img src="/logo.png" alt="" className="size-7" />
                  Bevy Periscope
                </a>
              </Hint>
            </h1>
            <div className="ml-auto flex items-center gap-3">
              {lost ? <Pill>RECONNECTING</Pill> : <Pill live>CONNECTED</Pill>}
              <Hint text={`Search and commands (${PALETTE_KEY})`}>
                <Button
                  variant="outline"
                  size="lg"
                  aria-label="Search and commands"
                  className="gap-2 px-2.5 text-text-secondary lg:pr-1.5"
                  onClick={() => setShowPalette(true)}
                >
                  <Search />
                  <span className="hidden lg:inline">Search…</span>
                  <Kbd className="ml-3 hidden lg:inline-flex">{PALETTE_KEY}</Kbd>
                </Button>
              </Hint>
              <Hint text="Ask about your game (a)">
                <Button
                  variant="outline"
                  size="lg"
                  aria-label="Ask about your game"
                  aria-pressed={showAsk}
                  className="gap-2 px-2.5 text-text-secondary aria-pressed:bg-accent aria-pressed:text-foreground"
                  onClick={() => setShowAsk(!showAsk)}
                >
                  <Sparkles />
                  <span className="hidden lg:inline">Ask</span>
                </Button>
              </Hint>
              <Hint text="Keyboard shortcuts (?)">
                <Button
                  variant="outline"
                  size="icon-lg"
                  aria-label="Keyboard shortcuts"
                  onClick={() => setShowShortcuts(true)}
                >
                  <Keyboard />
                </Button>
              </Hint>
              <ThemeToggle />
              <Button variant="outline" onClick={onDisconnect}>
                Disconnect
              </Button>
            </div>
          </div>
          {/* Every view, gathered under what it's about, so each is one click away and nine read as three groups. */}
          <div className="overflow-x-auto border-t">
            <TabsList
              variant="line"
              // Centred on the window, not the page beside the Watch rail: half the rail's 48px to the
              // left. With the sidebar open on a wide screen it pushes the page over, so there the
              // tabs centre on the page.
              className="flex! h-auto! w-full justify-start gap-0 px-4 pt-1.5 pb-2 md:-translate-x-6 md:justify-center md:px-8 lg:group-has-[[data-watch-shown]]/page:translate-x-0"
            >
              {VIEW_GROUPS.map(({ label, views }, index) => (
                <div key={views[0]} className={cn('flex shrink-0 flex-col', index > 0 && 'ml-2 border-l pl-2')}>
                  {/* Only a heading to look at: the tabs say what they are. */}
                  <span aria-hidden className="h-4 px-3 font-mono text-[10px] tracking-[0.12em] text-text-tertiary uppercase">
                    {label}
                  </span>
                  <div className="flex gap-1">
                    {views.map((value) => (
                      <TabsTrigger
                        key={value}
                        value={value}
                        className="h-9 flex-none rounded-md px-3 text-[15px] text-text-secondary after:hidden hover:bg-surface-hover hover:text-foreground data-active:text-foreground dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent data-active:bg-accent!"
                      >
                        {VIEWS.find((view) => view.value === value)?.label}
                      </TabsTrigger>
                    ))}
                  </div>
                </div>
              ))}
            </TabsList>
          </div>
        </header>

        {lost && (
          // A status, not an alert: it says what the page is doing, and clears by itself.
          <Alert
            role="status"
            className="justify-center rounded-none border-0 border-b bg-warning-subtle px-4 py-2 text-warning has-[>svg]:grid-cols-[auto_auto] md:px-8"
          >
            <WifiOff />
            <AlertDescription className="text-warning">
              Lost contact with the app. This page shows its last known state, and will reload when
              the app comes back.
            </AlertDescription>
          </Alert>
        )}

        <main className={`min-w-0 flex-1 px-4 py-8 md:px-8 ${PAGE_WIDTH}`}>
          <div className="mb-6 flex flex-col gap-3">
            <Eyebrow>{connection.url.replace(/^https?:\/\//, '')}</Eyebrow>
            <h2 className="text-[32px]/[1.08] font-semibold tracking-[-0.03em] md:text-[44px]/[1.08]">
              {view?.title}
            </h2>
          </div>
          {/* Never kept mounted, unlike the others: it reads the world afresh on each visit anyway,
              and reads nothing while hidden. */}
          <TabsContent value="home">
            <Home connection={connection} active={isActive('home')} onSearch={() => setShowPalette(true)} />
          </TabsContent>
          <TabsContent value="entities" keepMounted={keep('entities')}>
            <Entities connection={connection} active={isActive('entities')} />
          </TabsContent>
          <TabsContent value="resources" keepMounted={keep('resources')}>
            <Resources connection={connection} active={isActive('resources')} />
          </TabsContent>
          <TabsContent value="systems" keepMounted={keep('systems')}>
            <SystemsView connection={connection} active={isActive('systems')} />
          </TabsContent>
          <TabsContent value="query" keepMounted={keep('query')}>
            <QueryView connection={connection} active={isActive('query')} />
          </TabsContent>
          <TabsContent value="visualize" keepMounted={keep('visualize')}>
            <VisualizeView connection={connection} active={isActive('visualize')} />
          </TabsContent>
          <TabsContent value="events" keepMounted={keep('events')}>
            <EventsView connection={connection} active={isActive('events')} />
          </TabsContent>
          <TabsContent value="messages" keepMounted={keep('messages')}>
            <MessagesView connection={connection} active={isActive('messages')} />
          </TabsContent>
          <TabsContent value="types" keepMounted={keep('types')}>
            <TypesView connection={connection} active={isActive('types')} />
          </TabsContent>
        </main>
        <ShortcutsDialog open={showShortcuts} onOpenChange={setShowShortcuts} />
        <CommandPalette
          connection={connection}
          open={showPalette}
          onOpenChange={setShowPalette}
          onShowShortcuts={() => setShowShortcuts(true)}
          onAsk={() => setShowAsk(true)}
          onDisconnect={onDisconnect}
        />
      </Tabs>
      <AskPanel key={connection.connectedAt} connection={connection} open={showAsk} onClose={() => setShowAsk(false)} />
    </div>
  )
}
