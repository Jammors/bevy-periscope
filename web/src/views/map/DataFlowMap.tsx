import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { Workflow } from 'lucide-react'
import type { Connection } from '@/brp/world'
import { Console, CONSOLE_BODY } from '@/components/Console'
import { Segmented } from '@/components/Segmented'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Label } from '@/components/ui/label'
import { Dropdown } from '@/components/Dropdown'
import { useRoute, useRouteParam } from '@/lib/route'
import { useLoad } from '@/lib/useLoad'
import { cn } from '@/lib/utils'
import { listScheduleKinds, loadFlow, messageLabel, messageOf, systemLabel, withoutEngine } from '@/map/dataflow'
import {
  type AccessShown,
  conflictCounts,
  filterFlow,
  type FlowFocus,
  neighbours,
  orderFlow,
} from '@/map/flowLayout'
import { shortName } from '@/schema/registry'
import { FlowRail, FocusView, MatrixView } from '@/views/map/flowViews'
import { LoadingPanel, LoadingText } from '@/components/Loading'

const DEFAULT_SCHEDULE = 'Update'

const VIEWS = [
  { id: 'flow', label: 'Flow', title: 'Who writes each type, and who reads it' },
  { id: 'matrix', label: 'Matrix', title: 'Systems by types, with no lines, for big schedules' },
] as const

type ViewId = (typeof VIEWS)[number]['id']

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

/** A focus in the URL, as `system:name` or `type:name`. */
function readFocus(param: string | undefined): FlowFocus | undefined {
  const split = param?.indexOf(':') ?? -1
  if (!param || split === -1) return undefined
  const kind = param.slice(0, split)
  return kind === 'system' || kind === 'type' ? { kind, name: param.slice(split + 1) } : undefined
}

function AccessList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-text-secondary">{title}</p>
      {items.length === 0 ? (
        <p className="text-[13px] text-text-tertiary">None</p>
      ) : (
        <ul className="flex flex-col gap-0.5 font-mono text-xs">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function DataFlowMap({ connection, switcher }: MapViewProps) {
  const { client, registry } = connection
  const loadSchedules = useCallback(() => listScheduleKinds(client), [client])
  const schedules = useLoad(loadSchedules)
  // In the URL, so a reload or a link opens the same schedule, view and selection.
  const { go } = useRoute()
  const [chosen, setChosen] = useRouteParam('systems', 'schedule')
  const [viewParam, setView] = useRouteParam('systems', 'view')
  const [selectedParam, setSelectedParam] = useRouteParam('systems', 'selected')
  const [hideEngine, setHideEngine] = useState(true)
  const [hovered, setHovered] = useState<FlowFocus>()
  const [search, setSearch] = useState('')
  const [access, setAccess] = useState<AccessShown>('both')
  const [conflictsOnly, setConflictsOnly] = useState(false)

  // Flow is the default, which is also what a link from before Matrix, or to the old Graph view, opens.
  const view: ViewId = viewParam === 'matrix' ? 'matrix' : 'flow'
  const selected = readFocus(selectedParam)
  // Picking something is a step Back returns from, so following the flow can be retraced.
  const setSelected = (focus: FlowFocus | undefined, replace = false) =>
    setSelectedParam(focus && `${focus.kind}:${focus.name}`, { replace })

  const kinds = schedules.data ?? []
  const labels = kinds.map(({ label }) => label)
  const fallback = labels.includes(DEFAULT_SCHEDULE)
    ? DEFAULT_SCHEDULE
    : (kinds.find(({ own }) => own)?.label ?? labels[0])
  // The app's own schedules first, apart from Bevy's, once there are both.
  const mixed = kinds.some(({ own }) => own) && kinds.some(({ own }) => !own)
  const scheduleOptions = kinds
    .toSorted((a, b) => Number(b.own) - Number(a.own))
    .map(({ label, own }) => ({
      value: label,
      label,
      group: mixed ? (own ? 'With your systems' : "Only Bevy's systems") : undefined,
    }))
  const schedule = chosen && labels.includes(chosen) ? chosen : fallback
  const load = useCallback(
    () => (schedule ? loadFlow(client, schedule) : Promise.resolve(undefined)),
    [client, schedule],
  )
  const graph = useLoad(load)
  // A message's queue, `Messages<T>`, goes by the message's own name.
  const typeLabel = useCallback(
    (name: string) => {
      const message = messageOf(name)
      return message ? messageLabel(registry, message) : shortName(registry, name)
    },
    [registry],
  )

  const whole = useMemo(() => {
    if (!graph.data) return undefined
    return hideEngine ? withoutEngine(graph.data) : graph.data
  }, [graph.data, hideEngine])

  const flow = useMemo(() => {
    if (!whole) return undefined
    return orderFlow(filterFlow(whole, { search, access, conflictsOnly }, typeLabel))
  }, [whole, search, access, conflictsOnly, typeLabel])
  const conflicts = useMemo(() => (whole ? conflictCounts(whole) : new Map<string, number>()), [whole])

  const failure = schedules.error ?? graph.error
  if (failure) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {failure}
      </p>
    )
  }

  const systems = flow?.systems ?? []
  const types = flow?.types ?? []
  // Flow draws only the selection and what connects to it, so hovering picks one of those out.
  // Hovering anything else, such as another row in the list, leaves the drawing as it is.
  const shown = view === 'flow' && flow && selected ? neighbours(flow, selected) : undefined
  const inView = (item: FlowFocus) => (item.kind === 'system' ? shown?.systems : shown?.types)?.has(item.name)
  const focus = hovered && (view === 'matrix' || inView(hovered)) ? hovered : selected
  const related = flow && focus ? neighbours(flow, focus) : undefined
  const filtered = search.trim() !== '' || access !== 'both' || conflictsOnly

  const selectedSystem =
    selected?.kind === 'system' ? whole?.systems.find(({ name }) => name === selected.name) : undefined
  const selectedType =
    selected?.kind === 'type' ? whole?.types.find(({ name }) => name === selected.name) : undefined
  const contenders = (name: string) =>
    [
      ...new Set(
        (whole?.conflicts ?? []).flatMap(({ systems: [a, b] }) => (a === name ? [b] : b === name ? [a] : [])),
      ),
    ].map(systemLabel)

  const viewProps = {
    flow: flow ?? { systems: [], types: [], conflicts: [] },
    focus,
    selected,
    related,
    conflicts,
    typeLabel,
    onHover: setHovered,
    onSelect: (next: FlowFocus) =>
      setSelected(selected?.kind === next.kind && selected.name === next.name ? undefined : next),
  }

  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {!flow
              ? <LoadingText />
              : filtered
                ? `${systems.length} of ${whole?.systems.length} systems, ` +
                  `${types.length} of ${whole?.types.length} types`
                : `${systems.length} systems, ${types.length} types`}
          </p>
          <Segmented
            label="View"
            value={view}
            options={VIEWS.map(({ id, label, title }) => ({ value: id, label, title }))}
            onChange={(id) => setView(id === 'flow' ? undefined : id)}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id="hide-engine"
              checked={hideEngine}
              onCheckedChange={(checked) => setHideEngine(checked)}
            />
            <Label htmlFor="hide-engine">Hide Bevy systems</Label>
          </div>
          <Dropdown
            aria-label="Schedule"
            value={schedule}
            onValueChange={(next) => {
              setChosen(next)
              setSelected(undefined, true)
            }}
            options={scheduleOptions}
          />
          <Button variant="outline" size="sm" onClick={graph.reload}>
            Refresh
          </Button>
        </>
      }
      // Matrix only. Flow shows these details above its drawing, so the drawing has the width.
      aside={
        view === 'matrix' && (
        <div className="flex flex-col gap-3 p-5">
          {selectedSystem ? (
            <>
              <p className="font-semibold break-all">{systemLabel(selectedSystem.name)}</p>
              <p className="font-mono text-xs break-all text-text-tertiary">{selectedSystem.name}</p>
              {selectedSystem.broad && (
                <p className="text-[13px] text-warning">
                  This system has exclusive access, so it can touch anything.
                </p>
              )}
              <AccessList title="Writes" items={selectedSystem.writes.map(typeLabel)} />
              <AccessList title="Reads" items={selectedSystem.reads.map(typeLabel)} />
              <AccessList title="Can't run in parallel with" items={contenders(selectedSystem.name)} />
            </>
          ) : selectedType ? (
            <>
              <p className="font-semibold break-all">{typeLabel(selectedType.name)}</p>
              <p className="font-mono text-xs break-all text-text-tertiary">{selectedType.name}</p>
              <Button
                variant="outline"
                size="sm"
                className="w-fit"
                // A message's page is the message's, not its queue's.
                onClick={() => go('types', { type: messageOf(selectedType.name) ?? selectedType.name })}
              >
                About this type
              </Button>
              <AccessList title="Written by" items={selectedType.writers.map(systemLabel)} />
              <AccessList title="Read by" items={selectedType.readers.map(systemLabel)} />
              {(conflicts.get(selectedType.name) ?? 0) > 0 && (
                <p className="text-[13px] text-warning">
                  {conflicts.get(selectedType.name)} pairs of systems contend for this, so they can't run in
                  parallel.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-text-secondary">
              Hover a system or type to see what connects to it, and click to keep it selected.
            </p>
          )}
        </div>
        )
      }
      stats={[
        { label: 'Systems', value: whole?.systems.length ?? 0 },
        { label: 'Types touched', value: whole?.types.length ?? 0 },
        {
          label: 'Resources',
          value: whole?.types.filter(({ resource, message }) => resource && !message).length ?? 0,
        },
        { label: 'Messages', value: whole?.types.filter(({ message }) => message).length ?? 0 },
        {
          label: 'Access conflicts',
          value: whole?.conflicts.length ?? 0,
          note: whole?.conflicts.length ? 'these cannot run in parallel' : undefined,
          alert: true,
        },
      ]}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-3">
        <SearchBar
          compact
          label="Search systems and types"
          placeholder="Search systems and types…"
          value={search}
          onChange={setSearch}
          className="max-w-72"
        />
        <Dropdown
          aria-label="Show"
          value={access}
          onValueChange={(next) => setAccess(next as AccessShown)}
          options={[
            { value: 'both', label: 'Reads and writes' },
            { value: 'writes', label: 'Writes only' },
            { value: 'reads', label: 'Reads only' },
          ]}
        />
        <div className="flex items-center gap-2">
          <Checkbox id="conflicts-only" checked={conflictsOnly} onCheckedChange={setConflictsOnly} />
          <Label htmlFor="conflicts-only">Conflicts only</Label>
        </div>
      </div>
      {!flow ? (
        <LoadingPanel label="Reading the schedule…" className={CONSOLE_BODY} />
      ) : systems.length === 0 ? (
        <Empty className="h-96">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Workflow />
            </EmptyMedia>
            {filtered ? (
              <>
                <EmptyTitle>Nothing matches these filters</EmptyTitle>
                <EmptyDescription>Clear the search, or turn a filter off.</EmptyDescription>
              </>
            ) : (
              <>
                <EmptyTitle>No systems to show in {schedule}</EmptyTitle>
                <EmptyDescription>Turn off Hide Bevy systems, or pick another schedule.</EmptyDescription>
              </>
            )}
          </EmptyHeader>
        </Empty>
      ) : (
        <div className={cn('flex', CONSOLE_BODY)}>
          {view === 'flow' && (
            <FlowRail {...viewProps} expandAll={search.trim() !== ''} className="w-72 shrink-0 border-r" />
          )}
          <div className="min-w-0 flex-1 overflow-auto p-6">
            {view === 'flow' && (
              <section aria-label="Flow" className="flex flex-col gap-3">
                {selectedSystem ? (
                  <section aria-label="Details" className="flex flex-col gap-1.5 border-b pb-4">
                    <p className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-semibold">{systemLabel(selectedSystem.name)}</span>
                      <span className="font-mono text-xs break-all text-text-tertiary">{selectedSystem.name}</span>
                    </p>
                    {selectedSystem.broad && (
                      <p className="text-[13px] text-warning">
                        This system has exclusive access, so it can touch anything.
                      </p>
                    )}
                    {contenders(selectedSystem.name).length > 0 && (
                      <p className="text-[13px] text-text-secondary">
                        Can't run in parallel with{' '}
                        <span className="font-mono text-xs text-foreground">
                          {contenders(selectedSystem.name).join(', ')}
                        </span>
                      </p>
                    )}
                  </section>
                ) : selectedType ? (
                  <section aria-label="Details" className="flex flex-col gap-1.5 border-b pb-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold">{typeLabel(selectedType.name)}</span>
                      <span className="font-mono text-xs break-all text-text-tertiary">{selectedType.name}</span>
                      <Button
                        variant="outline"
                        size="sm"
                        // A message's page is the message's, not its queue's.
                        onClick={() => go('types', { type: messageOf(selectedType.name) ?? selectedType.name })}
                      >
                        About this type
                      </Button>
                    </div>
                    {(conflicts.get(selectedType.name) ?? 0) > 0 && (
                      <p className="text-[13px] text-warning">
                        {conflicts.get(selectedType.name)} pairs of systems contend for this, so they can't run
                        in parallel.
                      </p>
                    )}
                  </section>
                ) : null}
                <div className="flex gap-5 text-xs text-text-secondary">
                  <span className="flex items-center gap-2">
                    <svg width="24" height="4" aria-hidden="true">
                      <path d="M0 2h24" stroke="var(--ps-warning)" strokeWidth="2" />
                    </svg>
                    Writes
                  </span>
                  <span className="flex items-center gap-2">
                    <svg width="24" height="4" aria-hidden="true">
                      <path d="M0 2h24" stroke="var(--ps-info)" strokeWidth="2" strokeDasharray="4 3" />
                    </svg>
                    Reads
                  </span>
                </div>
                <FocusView {...viewProps} />
              </section>
            )}
            {view === 'matrix' && <MatrixView {...viewProps} />}
          </div>
        </div>
      )}
    </Console>
  )
}
