import { Fragment, type ReactNode, useCallback, useMemo, useState } from 'react'
import { Pause, Play, Trash2 } from 'lucide-react'
import {
  describeSendError,
  type EventType,
  eventTypes,
  formatWatched,
  MAX_WATCHED,
  messageCandidates,
  OBSERVE_EVENTS,
  parseWatched,
  resolveType,
  safeToWatch,
  TRIGGER_EVENT,
  triggerEvent,
  WRITE_MESSAGE,
  writeMessage,
} from '@/brp/events'
import { type Connection, listEntities } from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { Console, Pill, Tag } from '@/components/Console'
import { SearchBar } from '@/components/SearchBar'
import { ValuePreview } from '@/components/ValuePreview'
import { ValueTree } from '@/components/ValueTree'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { previewParts, previewText } from '@/schema/preview'
import { buildTree } from '@/schema/tree'
import { useRoute, useRouteParam } from '@/lib/route'
import { useEventLog, type LoggedEvent } from '@/lib/useEventLog'
import { changedResources, EFFECT_DELAY_MS, type ResourceChange, snapshot } from '@/lib/messageEffects'
import { useLoad } from '@/lib/useLoad'
import { useToast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { loadUsedMessages, messageLabel, SCHEDULE_GRAPH, type UsedMessage } from '@/map/dataflow'
import { defaultValue, entityFields } from '@/schema/edit'
import { isEngineCrate, matchesName, type Registry, shortName } from '@/schema/registry'

/** Past this many event types, the list gets a search of its own. */
const SEARCH_TYPES_FROM = 8

const KEPT_TITLE =
  "Bevy kept this from while Periscope wasn't watching, and sent it when the watch began. Its time is when it arrived."

function formatTime(ms: number) {
  const time = new Date(ms)
  return `${time.toLocaleTimeString([], { hour12: false })}.${String(time.getMilliseconds()).padStart(3, '0')}`
}

type EventsViewProps = { connection: Connection; active: boolean }

/** A live log of the event types you choose to watch, and forms to send events and messages. */
export function EventsView({ connection, active }: EventsViewProps) {
  const { client, registry, methods } = connection
  const types = useMemo(() => eventTypes(registry), [registry])
  const [param, setParam] = useRouteParam('events', 'watch')
  const watched = useMemo(() => parseWatched(param), [param])
  const [paused, setPaused] = useState(false)
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Set<number>>(new Set())
  const canObserve = methods.has(OBSERVE_EVENTS)
  const safe = safeToWatch(types, watched)
  const log = useEventLog({ client, types: canObserve ? safe : [], active, paused })

  // Built from what's actually watched, so a link's leftovers drop out on the first change.
  function setWatched(typePath: string, on: boolean) {
    const next = on ? [...safe, typePath] : safe.filter((other) => other !== typePath)
    setParam(formatWatched(next), { replace: true })
  }

  const shown = log.events.filter(
    (event) =>
      !search ||
      matchesName(registry, event.typePath, search) ||
      // Matches the preview as shown, so a search finds what the table says.
      previewText(previewParts(buildTree(registry, event.typePath, event.value)))
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )

  return (
    <Console
      header={
        <>
          <p className="text-[15px] font-semibold">Event log</p>
          {safe.length > 0 && (paused ? <Pill>PAUSED</Pill> : active && <Pill live>LIVE</Pill>)}
          <SearchBar
            compact
            shortcut={active}
            label="Search events"
            placeholder="Search by type or value…"
            value={search}
            onChange={setSearch}
            className="max-w-80 flex-1"
          />
          <span className="flex-1" />
          <Button
            variant="outline"
            size="sm"
            disabled={safe.length === 0}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play /> : <Pause />}
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button variant="outline" size="sm" disabled={log.events.length === 0} onClick={log.clear}>
            <Trash2 />
            Clear
          </Button>
        </>
      }
      aside={
        <div className="flex flex-col divide-y">
          <WatchList
            registry={registry}
            types={types}
            watched={safe}
            errors={log.errors}
            available={canObserve}
            onChange={setWatched}
          />
          <SendForms connection={connection} types={types} />
        </div>
      }
      stats={[
        { label: 'Watching', value: `${safe.length} of ${MAX_WATCHED}` },
        { label: 'Logged', value: log.received, note: log.held > 0 ? `${log.held} held` : undefined },
        { label: 'Event types', value: types.length },
      ]}
    >
      {paused && log.held > 0 && (
        <p role="status" className="border-b bg-muted/50 px-5 py-2 text-xs text-text-secondary">
          {log.held} new {log.held === 1 ? 'event is' : 'events are'} held back while paused.
        </p>
      )}
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-32">Received</TableHead>
            <TableHead className="w-48">Event</TableHead>
            <TableHead>Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((event) => (
            <EventRow
              key={event.id}
              registry={registry}
              event={event}
              open={open.has(event.id)}
              onToggle={() =>
                setOpen((current) => {
                  const next = new Set(current)
                  if (!next.delete(event.id)) {
                    next.add(event.id)
                  }
                  return next
                })
              }
            />
          ))}
          {shown.length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="whitespace-normal text-text-secondary">
                {log.events.length > 0
                  ? 'No events match this search.'
                  : safe.length > 0
                    ? 'Waiting for events…'
                    : `Choose up to ${MAX_WATCHED} event types to watch, and their events appear here as they fire.`}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Console>
  )
}

type EventRowProps = { registry: Registry; event: LoggedEvent; open: boolean; onToggle: () => void }

function EventRow({ registry, event, open, onToggle }: EventRowProps) {
  return (
    <>
      <TableRow
        aria-expanded={open}
        className={cn('cursor-pointer', event.kept && 'text-text-secondary')}
        onClick={onToggle}
      >
        <TableCell className="font-mono text-xs tabular-nums">{formatTime(event.receivedAt)}</TableCell>
        <TableCell title={event.typePath}>
          <span className="flex items-center gap-2">
            <span className="truncate">{shortName(registry, event.typePath)}</span>
            {event.kept && (
              <span title={KEPT_TITLE}>
                <Tag>KEPT</Tag>
              </span>
            )}
          </span>
        </TableCell>
        <TableCell>
          <ValuePreview registry={registry} typePath={event.typePath} value={event.value} />
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={3} className="px-5 pb-4 whitespace-normal">
            <ValueTree registry={registry} typePath={event.typePath} value={event.value} readOnly />
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

type WatchListProps = {
  registry: Registry
  types: EventType[]
  watched: string[]
  errors: Record<string, string>
  /** Whether the app's BRP can watch events at all. */
  available: boolean
  onChange: (typePath: string, on: boolean) => void
}

function WatchList({ registry, types, watched, errors, available, onChange }: WatchListProps) {
  const [search, setSearch] = useState('')
  if (!available) {
    return (
      <p className="p-5 text-sm text-text-secondary">
        This app's BRP doesn't offer <code className="font-mono">{OBSERVE_EVENTS}</code>, so Periscope can't watch its
        events.
      </p>
    )
  }
  if (types.length === 0) {
    return (
      <p className="p-5 text-sm text-text-secondary">
        This app has no event types registered with <code className="font-mono">#[reflect(Event)]</code>. Messages,
        read with <code className="font-mono">MessageReader</code>, can still be written below.
      </p>
    )
  }

  const full = watched.length >= MAX_WATCHED
  const visible = types.filter((type) => matchesName(registry, type.typePath, search))
  const groups = [
    { label: 'Yours', items: visible.filter((type) => !type.engine) },
    { label: "Bevy's", items: visible.filter((type) => type.engine) },
  ].filter(({ items }) => items.length > 0)

  return (
    <section aria-label="Event types" className="flex flex-col gap-3 p-5">
      <div>
        <p className="text-sm font-semibold">Watch</p>
        <p className="text-xs text-text-secondary">
          Events your observers see, up to {MAX_WATCHED} at once, since each one holds a connection to the app
          open. Messages can't be watched: BRP can only stream observer events.
        </p>
      </div>
      {types.length > SEARCH_TYPES_FROM && (
        <SearchBar compact label="Search event types" placeholder="Search event types…" value={search} onChange={setSearch} />
      )}
      {groups.map(({ label, items }) => (
        <Fragment key={label}>
          <p className="font-mono text-[11px] tracking-[0.08em] text-text-tertiary uppercase">{label}</p>
          <ul className="-mt-1 flex flex-col gap-1.5">
            {items.map((type) => {
              const checked = watched.includes(type.typePath)
              const id = `watch-${type.typePath}`
              return (
                <li key={type.typePath} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2" title={type.typePath}>
                    <Checkbox
                      id={id}
                      checked={checked && type.observable}
                      disabled={!type.observable || (full && !checked)}
                      onCheckedChange={(on) => onChange(type.typePath, on)}
                    />
                    <Label htmlFor={id} className="min-w-0 truncate font-normal">
                      {type.shortPath}
                    </Label>
                    {!type.observable && <Tag alert>NO SERDE</Tag>}
                  </div>
                  {!type.observable && (
                    <p className="pl-6 text-xs text-text-secondary">
                      Can't be watched: Bevy stops the app if it observes an event it can't serialize.
                    </p>
                  )}
                  {errors[type.typePath] && (
                    <p role="alert" className="pl-6 text-xs break-all text-destructive">
                      {errors[type.typePath]}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        </Fragment>
      ))}
      {visible.length === 0 && <p className="text-sm text-text-secondary">No event types match this search.</p>}
    </section>
  )
}

/** "Written by a, b · read by c", or what's missing. */
function usedBy({ writers, readers }: UsedMessage) {
  const written = writers.length > 0 ? `written by ${writers.join(', ')}` : 'no system writes it'
  const read = readers.length > 0 ? `read by ${readers.join(', ')}` : 'no system reads it'
  return `${written} · ${read}`
}

type EffectReportProps = { registry: Registry; message: UsedMessage; changed: ResourceChange[] }

/**
 * What changed after a message was written, among the resources its readers write. BRP can't
 * see a reader take a message, so this is the closest sign that one did.
 */
function EffectReport({ registry, message, changed }: EffectReportProps) {
  const { go } = useRoute()
  const name = messageLabel(registry, message.typePath)
  const readers = message.readers.join(', ')
  const link = (resource: string) => (
    <button
      key={resource}
      type="button"
      className="font-mono text-foreground underline underline-offset-2 hover:text-primary"
      onClick={() => go('resources', { resource })}
    >
      {shortName(registry, resource)}
    </button>
  )
  let text: ReactNode
  if (message.readers.length === 0) {
    text = <>No system reads {name}, so nothing will take it.</>
  } else if (message.effects.length === 0) {
    text = (
      <>
        {readers} {message.readers.length === 1 ? 'writes' : 'write'} no resources, so Periscope can't see
        whether {name} was read.
      </>
    )
  } else if (changed.length > 0) {
    return (
      <div role="status" className="flex flex-col gap-1.5 text-xs text-text-secondary">
        <p>
          After your {name}, {readers} {message.readers.length === 1 ? 'writes' : 'write'}{' '}
          {changed.length === 1 ? 'this, which changed' : 'these, which changed'}:
        </p>
        {changed.map(({ resource, lines, more }) => (
          <div key={resource} className="flex flex-col gap-0.5">
            {link(resource)}
            <ul className="flex flex-col font-mono text-[11px] wrap-anywhere text-foreground">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
              {more > 0 && <li className="text-text-tertiary">+{more} more changes</li>}
            </ul>
          </div>
        ))}
      </div>
    )
  } else {
    text = (
      <>
        Nothing {readers} {message.readers.length === 1 ? 'writes' : 'write'} changed after your {name}:{' '}
        {message.effects.map((resource, i) => [i > 0 && ', ', link(resource)])}.
      </>
    )
  }
  return (
    <p role="status" className="text-xs text-text-secondary">
      {text}
    </p>
  )
}

function SendForms({ connection, types }: { connection: Connection; types: EventType[] }) {
  const { client, registry, methods } = connection
  const toast = useToast()
  const candidates = useMemo(() => messageCandidates(registry), [registry])
  // The schedules say which types are messages, since the registry doesn't.
  const canFind = methods.has(SCHEDULE_GRAPH)
  const loadMessages = useCallback(
    () => (canFind ? loadUsedMessages(client) : Promise.resolve([])),
    [client, canFind],
  )
  const used = useLoad(loadMessages)
  const found = useMemo(
    () =>
      (used.data ?? [])
        .map((message) => ({
          typePath: message.typePath,
          shortPath: messageLabel(registry, message.typePath),
          detail: usedBy(message),
          group: isEngineCrate(message.typePath.split('::')[0]) ? "Bevy's" : 'Yours',
        }))
        // The app's own first, then Bevy's.
        .toSorted((a, b) => b.group.localeCompare(a.group) || a.shortPath.localeCompare(b.shortPath)),
    [used.data, registry],
  )
  const eventOptions = useMemo(
    () => types.map((type) => ({ ...type, group: type.engine ? "Bevy's" : 'Yours' })),
    [types],
  )
  const template = (typePath: string) => defaultValue(registry, typePath)
  // For fields that hold an entity, such as an entity event's target, offered by name.
  const loadEntities = useCallback(() => listEntities(client, registry), [client, registry])
  const entityList = useLoad(loadEntities)
  const entities = useMemo(
    () => (entityList.data ?? []).filter(({ engine }) => engine === undefined),
    [entityList.data],
  )
  const fields = (typePath: string) => entityFields(registry, typePath)
  // What the last message written seemed to do, from the resources its readers write.
  const [effect, setEffect] = useState<{ message: UsedMessage; changed: ResourceChange[] }>()

  return (
    <>
      {methods.has(TRIGGER_EVENT) && types.length > 0 && (
        <div className="flex flex-col gap-1.5 p-5">
          <AddValueForm
            label="Trigger event"
            options={eventOptions}
            dropdown={{ placeholder: 'Choose an event' }}
            entityFields={fields}
            entities={entities}
            resolve={(text) => resolveType(types, text)}
            template={template}
            keepValue
            onAdd={async (typePath, value) => {
              await triggerEvent(client, typePath, value)
              toast(`Triggered ${shortName(registry, typePath)}`)
            }}
            onAdded={() => {}}
            describeError={describeSendError}
          />
          <p className="text-xs text-text-secondary">
            For events your observers see. Only types with <code className="font-mono">#[reflect(Event)]</code> can
            be triggered.
          </p>
        </div>
      )}
      {methods.has(WRITE_MESSAGE) && (
        <div className="flex flex-col gap-1.5 p-5">
          <AddValueForm
            label="Write message"
            // Without the schedules, every type that might be a message, typed as before.
            options={canFind ? found : candidates}
            dropdown={canFind ? { placeholder: 'Choose a message', other: 'Another type…' } : undefined}
            entityFields={fields}
            entities={entities}
            // A message no system uses isn't listed, but can still be typed.
            resolve={(text) => resolveType(found, text) ?? resolveType(candidates, text)}
            template={template}
            keepValue
            describe={(typePath) => {
              const message = used.data?.find((item) => item.typePath === typePath)
              return (
                message && (
                  <p className="text-xs text-text-secondary">
                    {usedBy(message).replace(/^./, (first) => first.toUpperCase())}.
                  </p>
                )
              )
            }}
            onAdd={async (typePath, value) => {
              const message = used.data?.find((item) => item.typePath === typePath)
              const before = await snapshot(client, message?.effects ?? [])
              await writeMessage(client, typePath, value)
              toast(`Wrote ${shortName(registry, typePath)}`)
              setEffect(undefined)
              if (!message) return
              // BRP can't see a reader take a message, so this looks for what its readers write.
              await new Promise((resolve) => setTimeout(resolve, EFFECT_DELAY_MS))
              const after = await snapshot(client, message.effects)
              setEffect({ message, changed: changedResources(before, after) })
            }}
            onAdded={() => {}}
            describeError={describeSendError}
          />
          {effect && <EffectReport registry={registry} {...effect} />}
          <p className="text-xs text-text-secondary">
            {canFind ? (
              <>
                For messages your systems read with <code className="font-mono">MessageReader</code>. The ones your
                systems read or write are listed, and one no system uses can still be typed. Systems read a message
                on their next run, and BRP can't watch messages live.
              </>
            ) : (
              "BRP can't list which types are messages, so every other type is offered. Systems read a message on their next run."
            )}
          </p>
        </div>
      )}
    </>
  )
}
