import { type ReactNode, useCallback, useMemo, useState } from 'react'
import type { Connection } from '@/brp/world'
import { Console, Tag } from '@/components/Console'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useLoad } from '@/lib/useLoad'
import { cn } from '@/lib/utils'
import { listSchedules, loadFlow, systemLabel, withoutEngine } from '@/map/dataflow'
import { shortName } from '@/schema/registry'

const DEFAULT_SCHEDULE = 'Update'
const ROW = 44
const NODE_WIDTH = 216
const GAP = 240
const NODE_HEIGHT = 36

type MapViewProps = { connection: Connection; switcher: ReactNode; active: boolean }

type Selection = { kind: 'system' | 'type'; name: string }

function curve(fromRow: number, toRow: number) {
  const startX = NODE_WIDTH
  const endX = NODE_WIDTH + GAP
  const startY = fromRow * ROW + NODE_HEIGHT / 2
  const endY = toRow * ROW + NODE_HEIGHT / 2
  const middle = (startX + endX) / 2
  return `M${startX} ${startY}C${middle} ${startY} ${middle} ${endY} ${endX} ${endY}`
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
  const loadSchedules = useCallback(() => listSchedules(client), [client])
  const schedules = useLoad(loadSchedules)
  const [chosen, setChosen] = useState<string>()
  const [hideEngine, setHideEngine] = useState(true)
  const [selected, setSelected] = useState<Selection>()

  const labels = schedules.data ?? []
  const schedule = chosen ?? (labels.includes(DEFAULT_SCHEDULE) ? DEFAULT_SCHEDULE : labels[0])
  const load = useCallback(
    () => (schedule ? loadFlow(client, schedule) : Promise.resolve(undefined)),
    [client, schedule],
  )
  const graph = useLoad(load)

  const flow = useMemo(() => {
    if (!graph.data) return undefined
    return hideEngine ? withoutEngine(graph.data) : graph.data
  }, [graph.data, hideEngine])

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
  const typeRow = new Map(types.map(({ name }, i) => [name, i]))
  const rows = Math.max(systems.length, types.length, 1)
  const typeLabel = (name: string) => shortName(registry, name)

  function isRelated(system: string, type: string) {
    if (!selected) return true
    return selected.kind === 'system' ? selected.name === system : selected.name === type
  }

  const selectedSystem =
    selected?.kind === 'system' ? systems.find(({ name }) => name === selected.name) : undefined
  const selectedType =
    selected?.kind === 'type' ? types.find(({ name }) => name === selected.name) : undefined

  return (
    <Console
      header={
        <>
          {switcher}
          <p className="flex-1 text-[13px] text-text-secondary">
            {flow ? `${systems.length} systems, ${types.length} types` : 'Loading…'}
          </p>
          <div className="flex items-center gap-2">
            <Checkbox
              id="hide-engine"
              checked={hideEngine}
              onCheckedChange={(checked) => setHideEngine(checked)}
            />
            <Label htmlFor="hide-engine">Hide Bevy systems</Label>
          </div>
          <NativeSelect
            aria-label="Schedule"
            value={schedule ?? ''}
            onChange={(event) => {
              setChosen(event.target.value)
              setSelected(undefined)
            }}
          >
            {labels.map((label) => (
              <NativeSelectOption key={label} value={label}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button variant="outline" size="sm" onClick={graph.reload}>
            Refresh
          </Button>
        </>
      }
      aside={
        <div className="flex flex-col gap-3 p-5">
          {selectedSystem ? (
            <>
              <p className="font-semibold break-all">{systemLabel(selectedSystem.name)}</p>
              {selectedSystem.broad && (
                <p className="text-[13px] text-warning">
                  This system has exclusive access, so it can touch anything.
                </p>
              )}
              <AccessList title="Writes" items={selectedSystem.writes.map(typeLabel)} />
              <AccessList title="Reads" items={selectedSystem.reads.map(typeLabel)} />
            </>
          ) : selectedType ? (
            <>
              <p className="font-semibold break-all">{typeLabel(selectedType.name)}</p>
              <AccessList title="Written by" items={selectedType.writers.map(systemLabel)} />
              <AccessList title="Read by" items={selectedType.readers.map(systemLabel)} />
            </>
          ) : (
            <p className="text-sm text-text-secondary">
              Select a system, component or resource to see what connects to it.
            </p>
          )}
        </div>
      }
      stats={[
        { label: 'Systems', value: systems.length },
        { label: 'Types touched', value: types.length },
        { label: 'Resources', value: types.filter(({ resource }) => resource).length },
        {
          label: 'Access conflicts',
          value: flow?.conflicts ?? 0,
          note: flow?.conflicts ? 'these cannot run in parallel' : undefined,
          alert: true,
        },
      ]}
    >
      {flow && systems.length === 0 ? (
        <div className="flex h-96 flex-col items-center justify-center gap-1 p-6 text-center">
          <p className="font-semibold">No systems to show in {schedule}</p>
          <p className="text-sm text-text-secondary">
            Turn off Hide Bevy systems, or pick another schedule.
          </p>
        </div>
      ) : (
        <div className="h-180 overflow-auto p-6">
          <div className="mb-3 flex gap-5 text-xs text-text-secondary">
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
          <div className="relative" style={{ width: NODE_WIDTH * 2 + GAP, height: rows * ROW }}>
            <svg
              aria-hidden="true"
              width={NODE_WIDTH * 2 + GAP}
              height={rows * ROW}
              className="absolute inset-0"
              fill="none"
            >
              {systems.flatMap(({ name, reads, writes }, row) => [
                ...reads.map((type) => (
                  <path
                    key={`r${name}${type}`}
                    d={curve(row, typeRow.get(type) ?? 0)}
                    stroke="var(--ps-info)"
                    strokeDasharray="4 3"
                    opacity={isRelated(name, type) ? 1 : 0.15}
                  />
                )),
                ...writes.map((type) => (
                  <path
                    key={`w${name}${type}`}
                    d={curve(row, typeRow.get(type) ?? 0)}
                    stroke="var(--ps-warning)"
                    strokeWidth={1.5}
                    opacity={isRelated(name, type) ? 1 : 0.15}
                  />
                )),
              ])}
            </svg>
            {systems.map(({ name, broad }, row) => (
              <button
                key={name}
                type="button"
                title={name}
                aria-pressed={selected?.name === name}
                style={{ top: row * ROW, width: NODE_WIDTH, height: NODE_HEIGHT }}
                className={cn(
                  'absolute left-0 flex items-center gap-2 overflow-hidden rounded-md border bg-card px-2 text-left font-mono text-xs hover:bg-surface-hover',
                  selected?.name === name && 'border-primary',
                )}
                onClick={() => setSelected({ kind: 'system', name })}
              >
                <span className="truncate">{systemLabel(name)}</span>
                {broad && <Tag alert>ALL</Tag>}
              </button>
            ))}
            {types.map(({ name, resource }, row) => (
              <button
                key={name}
                type="button"
                title={name}
                aria-pressed={selected?.name === name}
                style={{
                  top: row * ROW,
                  left: NODE_WIDTH + GAP,
                  width: NODE_WIDTH,
                  height: NODE_HEIGHT,
                }}
                className={cn(
                  'absolute flex items-center gap-2 overflow-hidden rounded-md border bg-card px-2 text-left text-[13px] hover:bg-surface-hover',
                  selected?.name === name && 'border-primary',
                )}
                onClick={() => setSelected({ kind: 'type', name })}
              >
                <Tag>{resource ? 'RES' : 'COMP'}</Tag>
                <span className="truncate">{typeLabel(name)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Console>
  )
}
