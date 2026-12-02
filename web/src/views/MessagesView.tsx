import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, Info, TriangleAlert, Workflow } from 'lucide-react'
import { describeSendError, messageCandidates, resolveType, WRITE_MESSAGE, writeMessage } from '@/brp/events'
import { type Connection, listEntities, longestNameChars } from '@/brp/world'
import { AddValueForm } from '@/components/AddValueForm'
import { Console, Tag } from '@/components/Console'
import { Hint } from '@/components/Hint'
import { LoadingText, Spinner } from '@/components/Loading'
import { SearchBar } from '@/components/SearchBar'
import { ValueTree } from '@/components/ValueTree'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { monoNameColumnWidth } from '@/lib/columnWidths'
import { changedResources, EFFECT_DELAY_MS, type ResourceChange, snapshot } from '@/lib/messageEffects'
import { useRoute, useRouteParam } from '@/lib/route'
import { useLoad } from '@/lib/useLoad'
import { useToast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { loadUsedMessages, messageLabel, SCHEDULE_GRAPH, type UsedMessage } from '@/map/dataflow'
import { defaultValue, entityFields } from '@/schema/edit'
import { isEngineCrate, matchesName, type Registry, shortName } from '@/schema/registry'

type MessagesViewProps = { connection: Connection; active: boolean }

const isBevys = (typePath: string) => isEngineCrate(typePath.split('::')[0])

// The room a BEVY tag and its gap take, in monospace characters.
const TAG_CHARS = 6
// Room for the column's heading, and for "No system writes it" over two lines.
const MIN_SYSTEM_CHARS = 12
// System names are 13px monospace.
const SYSTEM_PX = 13

/**
 * The longest system name in each message's list, so a Written by or Read by column fits it.
 * A list of several wraps between them, so the longest one alone has to fit.
 */
function longestSystemChars(lists: string[][]) {
  let longest = MIN_SYSTEM_CHARS
  for (const list of lists) {
    for (const system of list) longest = Math.max(longest, system.length)
  }
  return longest
}

/** "Written by a, b · read by c", or what's missing. */
function usedBy({ writers, readers }: UsedMessage) {
  const written = writers.length > 0 ? `written by ${writers.join(', ')}` : 'no system writes it'
  const read = readers.length > 0 ? `read by ${readers.join(', ')}` : 'no system reads it'
  return `${written} · ${read}`
}

/** Update first, since it's where most of an app's systems run. */
function scheduleFor({ schedules }: UsedMessage) {
  return schedules.includes('Update') ? 'Update' : schedules[0]
}

/**
 * The message types your systems send each other with `MessageWriter` and `MessageReader`,
 * and a form to write one. Messages aren't events: observers can't see them, and BRP can't
 * stream them, so this lists who sends and reads each one instead of a live log.
 */
export function MessagesView({ connection, active }: MessagesViewProps) {
  const { client, registry, methods } = connection
  // The schedules say which types are messages, since the registry doesn't.
  const canFind = methods.has(SCHEDULE_GRAPH)
  const loadMessages = useCallback(
    () => (canFind ? loadUsedMessages(client) : Promise.resolve([])),
    [client, canFind],
  )
  const used = useLoad(loadMessages)
  const [selected, setSelected] = useRouteParam('messages', 'message')
  const [search, setSearch] = useState('')
  const { go } = useRoute()

  const messages = useMemo(
    () =>
      (used.data ?? []).toSorted(
        (a, b) =>
          Number(isBevys(a.typePath)) - Number(isBevys(b.typePath)) ||
          messageLabel(registry, a.typePath).localeCompare(messageLabel(registry, b.typePath)),
      ),
    [used.data, registry],
  )
  // From every message, so searching doesn't resize the column.
  const nameChars = useMemo(
    () =>
      longestNameChars(messages.map(({ typePath }) => messageLabel(registry, typePath))) +
      (messages.some(({ typePath }) => isBevys(typePath)) ? TAG_CHARS : 0),
    [messages, registry],
  )
  const writerChars = useMemo(() => longestSystemChars(messages.map(({ writers }) => writers)), [messages])
  const readerChars = useMemo(() => longestSystemChars(messages.map(({ readers }) => readers)), [messages])
  const shown = messages.filter((message) => matchesName(registry, message.typePath, search))
  const unread = messages.filter(({ readers }) => readers.length === 0).length

  return (
    <Console
      // The table has four columns, two of them lists of systems, so the form gets a quarter.
      narrowAside
      header={
        <>
          <p className="text-[15px] font-semibold">Messages</p>
          <SearchBar
            compact
            shortcut={active}
            label="Search messages"
            placeholder="Search by type…"
            value={search}
            onChange={setSearch}
            className="max-w-80 flex-1"
          />
        </>
      }
      aside={
        methods.has(WRITE_MESSAGE) ? (
          <WriteForm
            connection={connection}
            messages={messages}
            canFind={canFind}
            selected={selected}
          />
        ) : (
          <p className="p-5 text-sm text-text-secondary">
            This app's BRP doesn't offer <code className="font-mono">{WRITE_MESSAGE}</code>, so Periscope can't write
            its messages.
          </p>
        )
      }
      stats={[
        { label: 'Message types', value: canFind ? messages.length : '–' },
        { label: 'Yours', value: canFind ? messages.filter(({ typePath }) => !isBevys(typePath)).length : '–' },
        { label: 'No reader', value: canFind ? unread : '–' },
      ]}
    >
      {!canFind ? (
        <p className="p-5 text-sm text-text-secondary">
          This app's BRP doesn't offer <code className="font-mono">{SCHEDULE_GRAPH}</code>, so Periscope can't tell
          which types are messages, or which systems use them. You can still write one by its type name.
        </p>
      ) : used.status === 'failed' ? (
        <p role="alert" className="p-5 text-sm text-destructive">
          {used.error}
        </p>
      ) : !used.data ? (
        <p className="p-5 text-sm text-text-secondary">
          <LoadingText />
        </p>
      ) : (
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead style={{ width: monoNameColumnWidth(nameChars) }}>Message</TableHead>
              <TableHead style={{ width: monoNameColumnWidth(writerChars, SYSTEM_PX) }}>Written by</TableHead>
              <TableHead style={{ width: monoNameColumnWidth(readerChars, SYSTEM_PX) }}>Read by</TableHead>
              {/* Room for the icon-only Systems button, so the systems columns keep theirs. */}
              <TableHead className="w-14" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((message) => (
              <TableRow
                key={message.typePath}
                data-state={message.typePath === selected ? 'selected' : undefined}
                aria-selected={message.typePath === selected}
                className="cursor-pointer"
                onClick={() => setSelected(message.typePath, { replace: true })}
              >
                <TableCell title={message.typePath}>
                  {/* A block, so a long name is cut at the column's edge instead of running into the next. */}
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-mono">{messageLabel(registry, message.typePath)}</span>
                    {isBevys(message.typePath) && <Tag>BEVY</Tag>}
                  </div>
                </TableCell>
                <SystemsCell systems={message.writers} none="No system writes it" />
                <SystemsCell systems={message.readers} none="No system reads it" />
                <TableCell className="text-right">
                  <Hint text={`Show ${messageLabel(registry, message.typePath)} on the Systems tab`}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Show ${messageLabel(registry, message.typePath)} on the Systems tab`}
                      onClick={(event) => {
                        event.stopPropagation()
                        go('systems', { schedule: scheduleFor(message), selected: `type:${message.queue}` })
                      }}
                    >
                      <Workflow />
                    </Button>
                  </Hint>
                </TableCell>
              </TableRow>
            ))}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="whitespace-normal text-text-secondary">
                  {messages.length > 0
                    ? 'No message types match this search.'
                    : 'No system reads or writes a message. A message no system uses can still be written by its type name.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </Console>
  )
}

function SystemsCell({ systems, none }: { systems: string[]; none: string }) {
  return (
    <TableCell className="whitespace-normal">
      {systems.length > 0 ? (
        <span className="font-mono text-[13px]">{systems.join(', ')}</span>
      ) : (
        <span className="text-text-tertiary">{none}</span>
      )}
    </TableCell>
  )
}

type WriteFormProps = {
  connection: Connection
  messages: UsedMessage[]
  canFind: boolean
  /** The message chosen in the table, which the form starts with. */
  selected?: string
}

function WriteForm({ connection, messages, canFind, selected }: WriteFormProps) {
  const { client, registry } = connection
  const toast = useToast()
  const candidates = useMemo(() => messageCandidates(registry), [registry])
  const found = useMemo(
    () =>
      messages.map((message) => ({
        typePath: message.typePath,
        shortPath: messageLabel(registry, message.typePath),
        detail: usedBy(message),
        group: isBevys(message.typePath) ? "Bevy's" : 'Yours',
      })),
    [messages, registry],
  )
  const template = (typePath: string) => defaultValue(registry, typePath)
  // For fields that hold an entity, offered by name.
  const loadEntities = useCallback(() => listEntities(client, registry), [client, registry])
  const entityList = useLoad(loadEntities)
  const entities = useMemo(
    () => (entityList.data ?? []).filter(({ engine }) => engine === undefined),
    [entityList.data],
  )
  // What the last message written seemed to do, from the resources its readers write.
  const [checking, setChecking] = useState(false)
  const latestWrite = useRef(0)
  const [effect, setEffect] = useState<{
    message: UsedMessage
    changed: ResourceChange[]
    values: Map<string, unknown>
  }>()

  return (
    <div className="flex flex-col gap-1.5 p-5">
      <AddValueForm
        // Starts again with the type chosen in the table.
        key={selected}
        initial={selected}
        label="Write message"
        // Without the schedules, every type that might be a message, typed as before.
        options={canFind ? found : candidates}
        dropdown={canFind ? { placeholder: 'Choose a message', other: 'Another type…' } : undefined}
        entityFields={(typePath) => entityFields(registry, typePath)}
        entities={entities}
        entitiesLoading={entityList.status === 'loading'}
        // A message no system uses isn't listed, but can still be typed.
        resolve={(text) => resolveType(found, text) ?? resolveType(candidates, text)}
        template={template}
        keepValue
        describe={(typePath) => {
          const message = messages.find((item) => item.typePath === typePath)
          return (
            <>
              {/* Found in the schedules, which name every message, but with no schema to go by. */}
              {registry[typePath] === undefined && (
                <Alert className="border-warning/40 bg-warning-subtle text-warning">
                  <TriangleAlert />
                  <AlertDescription className="text-warning">
                    <p>
                      {messageLabel(registry, typePath)} isn't in your app's type registry, so Periscope can't
                      tell what fields it has, and BRP can't write it. Derive{' '}
                      <code className="font-mono">Reflect</code> on it and add{' '}
                      <code className="font-mono">#[reflect(Message)]</code>.
                    </p>
                  </AlertDescription>
                </Alert>
              )}
              {message && (
                <p className="text-xs text-text-secondary">
                  {usedBy(message).replace(/^./, (first) => first.toUpperCase())}.
                </p>
              )}
            </>
          )
        }}
        onAdd={async (typePath, value) => {
          const message = messages.find((item) => item.typePath === typePath)
          const before = await snapshot(client, message?.effects ?? [])
          await writeMessage(client, typePath, value)
          toast(`Wrote ${shortName(registry, typePath)}`)
          // The last report stays where it is while this one is checked, so the form doesn't jump.
          if (!message) {
            latestWrite.current++
            setEffect(undefined)
            setChecking(false)
            return
          }
          // Only the latest write reports. Sent quickly one after another, an earlier check can
          // finish after a later one, and would otherwise replace the newer report.
          const write = ++latestWrite.current
          setChecking(true)
          try {
            // BRP can't see a reader take a message, so this looks for what its readers write.
            await new Promise((resolve) => setTimeout(resolve, EFFECT_DELAY_MS))
            const after = await snapshot(client, message.effects)
            if (write === latestWrite.current) {
              setEffect({ message, changed: changedResources(before, after), values: after })
            }
          } finally {
            if (write === latestWrite.current) setChecking(false)
          }
        }}
        onAdded={() => {}}
        describeError={describeSendError}
      />
      {effect && <EffectReport registry={registry} checking={checking} {...effect} />}
      <p className="text-xs text-text-secondary">
        {canFind ? (
          <>
            For messages your systems read with <code className="font-mono">MessageReader</code>. The ones your
            systems read or write are listed, and one no system uses can still be typed. Systems read a message on
            their next run. BRP can't watch messages live, so Periscope looks for changes in what their readers
            write instead.
          </>
        ) : (
          "BRP can't list which types are messages, so every other type is offered. Systems read a message on their next run."
        )}
      </p>
    </div>
  )
}

type EffectReportProps = {
  registry: Registry
  message: UsedMessage
  changed: ResourceChange[]
  /** What each resource its readers write held after the message, to show in full. */
  values: Map<string, unknown>
  /** A newer message is being checked, and this report will be replaced in place. */
  checking?: boolean
}

/**
 * What changed after a message was written, among the resources its readers write. BRP can't
 * see a reader take a message, so this is the closest sign that one did.
 */
function EffectReport(props: EffectReportProps) {
  const { registry, values } = props
  return (
    <div className="flex flex-col gap-4">
      <EffectSummary {...props} />
      {[...values].map(([resource, value]) => (
        <div key={resource} className="flex flex-col gap-1.5">
          <p className="text-sm font-medium">
            <span className="font-mono">{shortName(registry, resource)}</span>{' '}
            <span className="font-normal text-text-secondary">now</span>
          </p>
          {/* Read here, so checking a message doesn't mean leaving the tab. Long values scroll. */}
          <div className="max-h-96 overflow-auto rounded-md border bg-background/60 p-2">
            <ValueTree registry={registry} typePath={resource} value={value} readOnly />
          </div>
        </div>
      ))}
    </div>
  )
}

const TONES = {
  read: { icon: CircleCheck, frame: 'border-success/40 bg-success-subtle', mark: 'text-success' },
  unchanged: { icon: CircleAlert, frame: 'border-warning/40 bg-warning-subtle', mark: 'text-warning' },
  unknown: { icon: Info, frame: 'border-info/40 bg-info-subtle', mark: 'text-info' },
}

/** Whether the message seemed to be read, as a heading and a sentence, with what changed. */
function EffectSummary({ registry, message, changed, checking }: EffectReportProps) {
  const { go } = useRoute()
  const name = messageLabel(registry, message.typePath)
  const readers = message.readers.join(', ')
  const verb = message.readers.length === 1 ? 'writes' : 'write'
  const link = (resource: string) => (
    <Hint key={resource} text="Open on the Resources tab">
      <Button
        variant="link"
        className="h-auto p-0 align-baseline text-[length:inherit] font-mono"
        onClick={() => go('resources', { resource })}
      >
        {shortName(registry, resource)}
      </Button>
    </Hint>
  )

  let tone: keyof typeof TONES
  let title: string
  let body: ReactNode
  if (message.readers.length === 0) {
    tone = 'unchanged'
    title = 'No reader'
    body = <>No system reads {name}, so nothing will take it.</>
  } else if (message.effects.length === 0) {
    tone = 'unknown'
    title = "Can't tell if it was read"
    body = (
      <>
        {readers} {verb} no resources, so Periscope can't see whether {name} was read.
      </>
    )
  } else if (changed.length > 0) {
    tone = 'read'
    title = 'Looks read'
    body = (
      <>
        After your {name}, {readers} {verb} {changed.length === 1 ? 'this, which changed' : 'these, which changed'}:
      </>
    )
  } else {
    tone = 'unchanged'
    title = 'Nothing changed'
    body = (
      <>
        Nothing {readers} {verb} changed after your {name}:{' '}
        {message.effects.map((resource, i) => [i > 0 && ', ', link(resource)])}.
      </>
    )
  }
  const { icon: Icon, frame, mark } = TONES[tone]

  return (
    <div className={cn('flex flex-col gap-2 rounded-lg border p-3', frame)}>
      <p className="flex items-center gap-2 text-sm font-semibold">
        {checking ? <Spinner className="size-4 shrink-0" /> : <Icon className={cn('size-4 shrink-0', mark)} aria-hidden />}
        {checking ? 'Checking…' : title}
      </p>
      <div role="status" className="flex flex-col gap-2.5 text-sm">
        <p>{body}</p>
        {changed.map(({ resource, lines, more }) => (
          <div key={resource} className="flex flex-col gap-1">
            {link(resource)}
            <ul className="flex flex-col gap-0.5 font-mono text-[13px] wrap-anywhere">
              {lines.map((line) => (
                <li key={line} className={line.includes('+ ') ? 'text-success' : undefined}>
                  {line}
                </li>
              ))}
              {more > 0 && <li className="text-text-secondary">+{more} more changes</li>}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}
