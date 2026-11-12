import { type FormEvent, useMemo, useState } from 'react'
import { type Connection, entityLabel, type EntityId } from '@/brp/world'
import { ComponentPicker } from '@/components/ComponentPicker'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { categoryColor } from '@/map/drawSpatial'
import { type PositionSource, sourceKey, sourceLabel } from '@/map/positionSource'
import { AUTO_TYPE_LIMIT, searchEntities, type SpatialEntity, type TypeMap } from '@/map/spatial'
import { resolveComponent } from '@/schema/registry'

const LIVE_OPTIONS = [
  { label: 'Live: off', intervalMs: 0 },
  { label: 'Live: 250ms', intervalMs: 250 },
  { label: 'Live: 1s', intervalMs: 1000 },
  { label: 'Live: 5s', intervalMs: 5000 },
]

const CUSTOM_SOURCE = 'custom'
const TOOLTIP_OFFSET = { x: 12, y: -30 }
/** Past this far across the map, a tooltip flips to the point's left so it stays on screen. */
const FLIP_MARGIN = 260

export function LiveSelect({ value, onChange }: { value: number; onChange: (ms: number) => void }) {
  return (
    <NativeSelect
      aria-label="Live map"
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {LIVE_OPTIONS.map((option) => (
        <NativeSelectOption key={option.intervalMs} value={option.intervalMs}>
          {option.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}

type SourceSelectProps = {
  connection: Connection
  label: string
  value: PositionSource | undefined
  options: PositionSource[]
  customOpen: boolean
  onChoose: (source: PositionSource) => void
  onCustom: () => void
}

export function SourceSelect(props: SourceSelectProps) {
  const { connection, label, value, options, customOpen, onChoose, onCustom } = props
  const sources = options.filter(
    (option, i, all) => all.findIndex((other) => sourceKey(other) === sourceKey(option)) === i,
  )

  return (
    <NativeSelect
      aria-label={label}
      value={customOpen ? CUSTOM_SOURCE : value ? sourceKey(value) : ''}
      onChange={({ target }) => {
        if (target.value === CUSTOM_SOURCE) {
          onCustom()
          return
        }
        const [component, path] = target.value.split('|')
        onChoose({ component, path })
      }}
    >
      {sources.map((option) => (
        <NativeSelectOption key={sourceKey(option)} value={sourceKey(option)}>
          {sourceLabel(connection.registry, option)}
        </NativeSelectOption>
      ))}
      <NativeSelectOption value={CUSTOM_SOURCE}>Custom…</NativeSelectOption>
    </NativeSelect>
  )
}

type CustomSourceFormProps = { connection: Connection; onUse: (source: PositionSource) => void }

export function CustomSourceForm({ connection: { registry }, onUse }: CustomSourceFormProps) {
  const [component, setComponent] = useState('')
  const [path, setPath] = useState('')
  const [error, setError] = useState<string>()

  function apply(event: FormEvent) {
    event.preventDefault()
    const resolved = resolveComponent(registry, component)
    if (resolved) {
      onUse({ component: resolved, path: path.trim() })
    } else {
      setError(`Unknown component: ${component || '(empty)'}`)
    }
  }

  return (
    <form className="flex flex-wrap items-center gap-2 border-b px-5 py-3" onSubmit={apply}>
      <ComponentPicker
        label="Position component"
        className="min-w-48 flex-1"
        registry={registry}
        placeholder="Component"
        value={component}
        onChange={setComponent}
        onPick={(type) => setComponent(type.typePath)}
      />
      <Input
        aria-label="Position field"
        className="max-w-56 min-w-32 flex-1"
        placeholder="Field, like location"
        value={path}
        onChange={(event) => setPath(event.target.value)}
      />
      <Button type="submit" size="sm">
        Use position
      </Button>
      {error && (
        <p role="alert" className="w-full text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

type EntitySearchProps = {
  entities: SpatialEntity[]
  onPick: (entity: SpatialEntity) => void
  active: boolean
}

export function EntitySearch({ entities, onPick, active }: EntitySearchProps) {
  const [search, setSearch] = useState('')
  const results = useMemo(() => searchEntities(entities, search), [entities, search])

  function pick(entity: SpatialEntity) {
    onPick(entity)
    setSearch('')
  }

  return (
    // Centred, and narrow enough on smaller maps to clear the type legend.
    <div className="absolute top-3 left-1/2 flex w-[clamp(12rem,calc(100%-31rem),28rem)] -translate-x-1/2 flex-col gap-1">
      <SearchBar
        compact
        label="Find an entity"
        placeholder="Find an entity…"
        value={search}
        onChange={setSearch}
        onEnter={() => results[0] && pick(results[0])}
        shortcut={active}
      />
      {search.trim() !== '' && results.length === 0 && (
        <p className="rounded-md border bg-popover p-2 text-[13px] text-text-secondary">
          No plotted entities match. Only entities with a position appear here.
        </p>
      )}
      {results.length > 0 && (
        <ul className="rounded-md border bg-popover p-1">
          {results.map((entity) => (
            <li key={entity.key}>
              <button
                type="button"
                className="flex w-full justify-between gap-2 rounded-sm px-2 py-1 text-left text-[13px] hover:bg-accent"
                onClick={() => pick(entity)}
              >
                <span className="truncate">{entity.name}</span>
                <span className="font-mono text-[11px] text-text-tertiary">
                  {entityLabel(entity.id)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type TypeLegendProps = {
  types: TypeMap | undefined
  error: string | undefined
  count: number
  onLoad: () => void
}

export function TypeLegend({ types, error, count, onLoad }: TypeLegendProps) {
  return (
    <div className="absolute top-3 right-3 flex max-w-56 flex-col gap-1 rounded-md bg-card/90 p-2">
      {types ? (
        types.legend.map(({ label, count: total }) => (
          <p key={label} className="flex items-center gap-2 text-xs">
            <span
              aria-hidden
              data-testid="legend-swatch"
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: `var(${categoryColor(types.legend, label)})` }}
            />
            <span className="truncate">{label}</span>
            <span className="ml-auto font-mono text-[11px] text-text-tertiary">{total}</span>
          </p>
        ))
      ) : count > AUTO_TYPE_LIMIT ? (
        <>
          <Button variant="outline" size="sm" onClick={onLoad}>
            Colour by type
          </Button>
          <p className="text-xs text-text-secondary">This can briefly pause a large app.</p>
        </>
      ) : (
        count > 0 && <p className="text-xs text-text-secondary">Loading types…</p>
      )}
      {error && (
        <p role="alert" className="text-xs break-all text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

type MapTooltipProps = {
  /** Where the point is on the map, so the tooltip stays with it as it moves. */
  at: { x: number; y: number }
  mapWidth: number
  name?: string
  id: EntityId
  type?: string
}

/** A label pinned beside a point, with its identity in the accent colour. */
export function MapTooltip({ at, mapWidth, name, id, type }: MapTooltipProps) {
  const flipped = at.x > mapWidth - FLIP_MARGIN
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute rounded-sm border border-border-strong bg-card/92 px-[7px] py-[3px] font-mono text-[11px] whitespace-nowrap text-foreground"
      style={{
        left: at.x + (flipped ? -TOOLTIP_OFFSET.x : TOOLTIP_OFFSET.x),
        top: at.y + TOOLTIP_OFFSET.y,
        transform: flipped ? 'translateX(-100%)' : undefined,
      }}
    >
      {name ?? 'Unnamed'} · <span className="text-primary">{entityLabel(id)}</span>
      {type ? ` · ${type}` : ''}
    </span>
  )
}
