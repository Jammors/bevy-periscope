import { type KeyboardEvent, useEffect, useId, useMemo, useState } from 'react'
import {
  Bookmark,
  Box,
  ClipboardPaste,
  Code,
  Boxes,
  Crosshair,
  Database,
  Eye,
  Globe,
  House,
  Keyboard,
  LayoutGrid,
  ListFilter,
  ListTree,
  LogOut,
  type LucideIcon,
  Map as MapIcon,
  Mail,
  Moon,
  Plus,
  Puzzle,
  Radio,
  Search,
  Shapes,
  Sparkles,
  Sun,
  Workflow,
} from 'lucide-react'
import {
  type Connection,
  entityLabel,
  type EntitySummary,
  findResources,
  listEntities,
  parseEntityJson,
  spawnComponents,
  spawnEntity,
} from '@/brp/world'
import { spawnedMessage } from '@/components/SpawnFromJson'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@/components/ui/empty'
import { Kbd } from '@/components/ui/kbd'
import { type FuzzyMatch, fuzzyMatch } from '@/lib/fuzzy'
import { type Tab, TABS, useRoute } from '@/lib/route'
import { useSavedQueries } from '@/lib/savedQueries'
import { setTheme, useTheme } from '@/lib/theme'
import { useToast } from '@/lib/toast'
import { useCopyText } from '@/lib/useCopy'
import { cn } from '@/lib/utils'
import { ANY_TYPE, useNotifyWorldChange } from '@/lib/worldChanges'
import { decodeQuery, encodeQuery, entitiesWith } from '@/query/model'
import { toRust } from '@/query/rust'
import { canSerialize, componentTypes, shortName } from '@/schema/registry'
import { ROLE_LABELS, typeRows } from '@/schema/typeInfo'
import { MODES } from '@/views/map/VisualizeView'

const GROUPS = ['Saved queries', 'Go to', 'Actions', 'Entities', 'Resources', 'Components', 'Types'] as const

type Group = (typeof GROUPS)[number]

/** Groups listed before anything is typed. The world's contents need a search. */
const BROWSE_GROUPS: Group[] = ['Saved queries', 'Go to', 'Actions']

/** The most each group shows, so a short search can't bury the rest under a thousand entities. */
const GROUP_LIMIT: Partial<Record<Group, number>> = { Entities: 8, Resources: 6, Components: 6 }

type Item = {
  id: string
  group: Group
  label: string
  /** Shown beside the label, and searched when the label doesn't match. */
  detail?: string
  /** A key that does the same outside the palette. */
  shortcut?: string
  icon: LucideIcon
  run: () => void
}

type Ranked = Item & { match: FuzzyMatch }

// A match on the detail, like an entity's ID, counts for less than one on the label.
const DETAIL_PENALTY = 20

function rank(items: Item[], search: string) {
  const ranked: Ranked[] = []
  for (const item of items) {
    const onLabel = fuzzyMatch(search, item.label)
    if (onLabel) {
      ranked.push({ ...item, match: onLabel })
      continue
    }
    const onDetail = item.detail === undefined ? undefined : fuzzyMatch(search, item.detail)
    if (onDetail) {
      ranked.push({ ...item, match: { score: onDetail.score - DETAIL_PENALTY, indices: [] } })
    }
  }
  return ranked.toSorted((a, b) => b.match.score - a.match.score)
}

/** Results by group, the group with the best match first, each within its limit. */
function groupResults(items: Item[], search: string) {
  const searching = search.trim() !== ''
  const shown = searching ? items : items.filter(({ group }) => BROWSE_GROUPS.includes(group))
  const ranked = searching ? rank(shown, search) : shown.map((item) => ({ ...item, match: { score: 0, indices: [] } }))
  return GROUPS.map((group) => ({
    group,
    items: ranked.filter((item) => item.group === group).slice(0, GROUP_LIMIT[group]),
  }))
    .filter(({ items: groupItems }) => groupItems.length > 0)
    .toSorted((a, b) => (searching ? b.items[0].match.score - a.items[0].match.score : 0))
}

/** The label, with the letters the search matched picked out. */
function Matched({ text, indices }: { text: string; indices: number[] }) {
  if (indices.length === 0) {
    return text
  }
  const picked = new Set(indices)
  // Split by UTF-16 unit, the way the match counted.
  return text.split('').map((char, i) =>
    picked.has(i) ? (
      <mark key={i} className="bg-transparent font-semibold text-accent-text">
        {char}
      </mark>
    ) : (
      char
    ),
  )
}

const TAB_ITEMS: { tab: Tab; label: string; icon: LucideIcon }[] = [
  { tab: 'home', label: 'Home', icon: House },
  { tab: 'entities', label: 'Entities', icon: Boxes },
  { tab: 'resources', label: 'Resources', icon: Database },
  { tab: 'query', label: 'Query', icon: ListFilter },
  { tab: 'types', label: 'Types', icon: Shapes },
  { tab: 'systems', label: 'Systems', icon: Workflow },
  { tab: 'events', label: 'Events', icon: Radio },
  { tab: 'messages', label: 'Messages', icon: Mail },
  { tab: 'visualize', label: 'Visualize', icon: MapIcon },
]

const MODE_ICONS: Record<string, LucideIcon> = {
  hierarchy: ListTree,
  archetypes: LayoutGrid,
  spatial: Crosshair,
  globe: Globe,
}

type PaletteProps = {
  connection: Connection
  open: boolean
  onOpenChange: (open: boolean) => void
  onShowShortcuts: () => void
  onAsk: () => void
  onDisconnect: () => void
}

/** One search for every place, entity, resource, component and command, on Ctrl+K. */
export function CommandPalette({ open, onOpenChange, ...props }: PaletteProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Near the top rather than centred, so the results grow downwards as they come in. */}
      <DialogContent
        showCloseButton={false}
        className="top-[12svh] flex max-h-[76svh] translate-y-0 flex-col gap-0 overflow-hidden p-0 shadow-2xl sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Search and commands</DialogTitle>
        {/* Inside the popup, which unmounts on close, so each opening starts fresh. */}
        <PaletteBody {...props} close={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

type BodyProps = Omit<PaletteProps, 'open' | 'onOpenChange'> & { close: () => void }

function PaletteBody({ connection, onShowShortcuts, onAsk, onDisconnect, close }: BodyProps) {
  const { client, registry, methods } = connection
  const { route, go } = useRoute()
  const entityParams = route.params.entities
  const openQuery = route.params.query?.q
  const copyText = useCopyText()
  const saved = useSavedQueries()
  const theme = useTheme()
  const notifyChange = useNotifyWorldChange()
  const toast = useToast()
  const listId = useId()
  const [search, setSearch] = useState('')
  const [active, setActive] = useState(0)
  // Read when the palette opens, so it finds what's in the world now.
  const [entities, setEntities] = useState<EntitySummary[]>()
  const [resources, setResources] = useState<string[]>()

  useEffect(() => {
    let cancelled = false
    listEntities(client, registry)
      .then((list) => !cancelled && setEntities(list))
      .catch(() => !cancelled && setEntities([]))
    findResources(client)
      .then(({ present }) => !cancelled && setResources(present))
      .catch(() => !cancelled && setResources([]))
    return () => {
      cancelled = true
    }
  }, [client, registry])

  const components = useMemo(() => componentTypes(registry), [registry])
  // Messages need the schedules, which the palette doesn't read, so those are found on the tab.
  const types = useMemo(() => typeRows(registry, new Set()), [registry])

  const items = useMemo((): Item[] => {
    const list: Item[] = []
    for (const { name, query } of saved.items) {
      list.push({
        id: `saved:${name}`,
        group: 'Saved queries',
        label: name,
        icon: Bookmark,
        run: () => go('query', { q: encodeQuery(query) }),
      })
    }
    for (const { tab, label, icon } of TAB_ITEMS) {
      list.push({ id: `tab:${tab}`, group: 'Go to', label, icon, shortcut: String(TABS.indexOf(tab)), run: () => go(tab) })
    }
    for (const { id, label } of MODES) {
      list.push({
        id: `visualize:${id}`,
        group: 'Go to',
        label: `${label} view`,
        detail: 'Visualize',
        icon: MODE_ICONS[id] ?? MapIcon,
        run: () => go('visualize', { mode: id }),
      })
    }
    if (methods.has('world.spawn_entity')) {
      list.push({
        id: 'spawn',
        group: 'Actions',
        label: 'Spawn entity',
        icon: Plus,
        run: async () => {
          try {
            const entity = await spawnEntity(client, 'New entity')
            notifyChange(ANY_TYPE)
            go('entities', { entity: entityLabel(entity) })
          } catch (error) {
            toast(`Couldn't spawn: ${error instanceof Error ? error.message : String(error)}`, { error: true })
          }
        },
      })
      list.push({
        id: 'spawn-json',
        group: 'Actions',
        label: 'Spawn from the clipboard',
        detail: 'JSON, as y copies it',
        icon: ClipboardPaste,
        run: async () => {
          try {
            const components = parseEntityJson(await navigator.clipboard.readText())
            const { entity, skipped } = await spawnComponents(client, components)
            notifyChange(ANY_TYPE)
            toast(spawnedMessage(connection, entity, skipped), { error: skipped.length > 0 })
            go('entities', { entity: entityLabel(entity) })
          } catch (error) {
            toast(`Couldn't spawn from the clipboard: ${error instanceof Error ? error.message : String(error)}`, {
              error: true,
            })
          }
        },
      })
    }
    // The query open on the Query tab, even from another tab.
    const query = openQuery === undefined ? undefined : decodeQuery(openQuery)
    if (query) {
      list.push({
        id: 'query-rust',
        group: 'Actions',
        label: 'Copy the query as Rust',
        detail: 'The Bevy Query type for the open query',
        icon: Code,
        run: () => copyText('the query as Rust', toRust(query, registry)),
      })
    }
    // Whichever the Entities tab isn't showing, keeping the entity it has open.
    const { bevy, ...others } = entityParams ?? {}
    list.push(
      {
        id: 'owner',
        group: 'Actions',
        label: bevy === undefined ? "Show Bevy's entities" : 'Show your entities',
        icon: Eye,
        shortcut: 'b',
        run: () => go('entities', bevy === undefined ? { ...others, bevy: '1' } : others),
      },
      {
        id: 'theme',
        group: 'Actions',
        label: theme === 'night' ? 'Switch to day theme' : 'Switch to night theme',
        icon: theme === 'night' ? Sun : Moon,
        run: () => setTheme(theme === 'night' ? 'day' : 'night'),
      },
      {
        id: 'ask',
        group: 'Actions',
        label: 'Ask about your game',
        icon: Sparkles,
        shortcut: 'a',
        run: onAsk,
      },
      {
        id: 'shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        icon: Keyboard,
        shortcut: '?',
        run: onShowShortcuts,
      },
      { id: 'disconnect', group: 'Actions', label: 'Disconnect', icon: LogOut, run: onDisconnect },
    )
    for (const { id, name, engine } of entities ?? []) {
      const label = entityLabel(id)
      list.push({
        id: `entity:${label}`,
        group: 'Entities',
        label: name ?? `Entity ${label}`,
        detail: engine ? `${label} · Bevy` : label,
        icon: Box,
        run: () => go('entities', { entity: label, ...(engine && { bevy: '1' }) }),
      })
    }
    for (const typePath of resources ?? []) {
      list.push({
        id: `resource:${typePath}`,
        group: 'Resources',
        label: shortName(registry, typePath),
        detail: typePath,
        icon: Database,
        run: () => go('resources', { resource: typePath }),
      })
    }
    for (const { typePath, shortPath } of components) {
      const query = entitiesWith(typePath, canSerialize(registry, typePath))
      list.push({
        id: `component:${typePath}`,
        group: 'Components',
        label: `Entities with ${shortPath}`,
        detail: typePath,
        icon: Puzzle,
        run: () => go('query', { q: encodeQuery(query) }),
      })
    }
    for (const { typePath, name, roles } of types) {
      list.push({
        id: `type:${typePath}`,
        group: 'Types',
        // Not the bare name, which the resource or component entries above already use.
        label: `About ${name}`,
        detail: `${roles.map((role) => ROLE_LABELS[role]).join(', ')} · ${typePath}`,
        icon: Shapes,
        run: () => go('types', { type: typePath }),
      })
    }
    return list
  }, [saved.items, methods, connection, client, registry, entities, resources, components, types, theme, entityParams, openQuery, copyText, go, notifyChange, toast, onShowShortcuts, onAsk, onDisconnect])

  const groups = useMemo(() => groupResults(items, search), [items, search])
  const flat = groups.flatMap((group) => group.items)
  const current = Math.min(active, flat.length - 1)
  const loading = entities === undefined || resources === undefined

  // Keeps the highlighted result in view as the arrow keys move past the edge.
  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: 'nearest' })
  }, [listId, current])

  function choose(item: Item | undefined) {
    if (item) {
      close()
      item.run()
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    const step = (by: number) => {
      event.preventDefault()
      setActive((current + by + flat.length) % Math.max(flat.length, 1))
    }
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) {
      step(1)
    } else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) {
      step(-1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(flat[current])
    }
  }

  // Where each group starts in `flat`, so every option knows its position for the arrow keys.
  const starts = groups.map((_, g) => groups.slice(0, g).reduce((sum, { items: before }) => sum + before.length, 0))
  return (
    <>
      <div className="flex items-center gap-3 border-b px-4">
        <Search aria-hidden className="size-4.5 shrink-0 text-text-tertiary" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={flat.length > 0 ? `${listId}-${current}` : undefined}
          aria-label="Search entities, resources, components and commands"
          placeholder="Search entities, resources, components and commands…"
          className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-text-tertiary"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setActive(0)
          }}
          onKeyDown={handleKeyDown}
        />
        <Kbd>Esc</Kbd>
      </div>

      <div id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.map(({ group, items: groupItems }, g) => (
          <div key={group} role="group" aria-label={group} className="pb-1">
            <p className="px-2.5 pt-2.5 pb-1.5 font-mono text-[11px] tracking-[0.08em] text-text-tertiary uppercase">
              {group}
            </p>
            {groupItems.map((item, i) => {
              const position = starts[g] + i
              const selected = position === current
              const Icon = item.icon
              return (
                <div
                  key={item.id}
                  id={`${listId}-${position}`}
                  role="option"
                  aria-selected={selected}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm',
                    selected && 'bg-accent',
                  )}
                  onMouseMove={() => position !== current && setActive(position)}
                  onClick={() => choose(item)}
                >
                  <span
                    className={cn(
                      'grid size-7 shrink-0 place-items-center rounded-md border transition-colors',
                      selected ? 'border-primary bg-primary text-primary-foreground' : 'bg-muted/60 text-text-secondary',
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 truncate">
                    <Matched text={item.label} indices={item.match.indices} />
                  </span>
                  <span className="ml-auto flex shrink-0 items-center gap-2 pl-2">
                    {item.detail && (
                      <span className="max-w-48 truncate font-mono text-xs text-text-tertiary" title={item.detail}>
                        {item.detail}
                      </span>
                    )}
                    {item.shortcut && (
                      <Kbd>{item.shortcut}</Kbd>
                    )}
                    <span aria-hidden className={cn('w-4 text-text-tertiary', !selected && 'invisible')}>
                      ↵
                    </span>
                  </span>
                </div>
              )
            })}
          </div>
        ))}
        {flat.length === 0 && (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Search />
              </EmptyMedia>
              <EmptyDescription>
                {loading ? 'Reading the world…' : `Nothing matches “${search.trim()}”.`}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>

      <div className="flex items-center gap-4 border-t px-4 py-2.5 text-xs text-text-tertiary">
        <span className="flex items-center gap-1.5">
          <Kbd>↑↓</Kbd> Move
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd> Open
        </span>
        <span className="ml-auto">
          {loading
            ? 'Reading the world…'
            : search.trim() === ''
              ? 'Type to search entities, resources and components'
              : `${flat.length} shown`}
        </span>
      </div>
    </>
  )
}
