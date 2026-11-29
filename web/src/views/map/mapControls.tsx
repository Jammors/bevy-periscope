import { type FormEvent, type ReactNode, useMemo, useState } from 'react'
import { type Connection, entityLabel, type EntityId } from '@/brp/world'
import { ComponentPicker } from '@/components/ComponentPicker'
import { Highlight } from '@/components/Highlight'
import { QueryChips } from '@/components/QueryChips'
import { SearchBar } from '@/components/SearchBar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { categoryColor } from '@/map/drawSpatial'
import { type PositionSource, sourceKey, sourceLabel } from '@/map/positionSource'
import {
  AUTO_TYPE_LIMIT,
  type EntityFilter,
  searchEntities,
  type SpatialEntity,
  type TypeMap,
} from '@/map/spatial'
import { EMPTY_QUERY } from '@/query/model'
import { type Registry, resolveComponent } from '@/schema/registry'
import { LoadingText } from '@/components/Loading'

const CUSTOM_SOURCE = 'custom'

/** Says a large world was read only up to its budget, with a way to read the rest. */
export function BudgetBanner({ shown, total, onLoadAll }: { shown: number; total: number; onLoadAll: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/50 px-5 py-2 text-sm">
      <p className="text-text-secondary">
        Showing {shown.toLocaleString()} of {total.toLocaleString()} entities. Reading them all pauses your app for
        longer, so Periscope stopped here. Narrow what's plotted with <strong>Show</strong>, or
      </p>
      <Button variant="outline" size="sm" onClick={onLoadAll}>
        Load all {total.toLocaleString()}
      </Button>
    </div>
  )
}

/** Plots only entities with one of the app's own components. */
export function OnlyYoursToggle({ id, checked, onChange }: { id: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div
      className="flex items-center gap-2"
      title="Plot only entities with at least one of your app's own components, leaving out Bevy's, such as a model's meshes"
    >
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id}>Only yours</Label>
    </div>
  )
}
const TOOLTIP_OFFSET = { x: 12, y: -30 }
/** Past this far across the map, a tooltip flips to the point's left so it stays on screen. */
const FLIP_MARGIN = 260

type SourceSelectProps = {
  connection: Connection
  label: string
  value: PositionSource | undefined
  options: PositionSource[]
  customOpen: boolean
  onChoose: (source: PositionSource) => void
  onCustom: () => void
  /** Called when the picker gets focus, for a view that only looks for sources once asked. */
  onFocus?: () => void
  /** Shows that more sources are still being looked for. */
  finding?: boolean
}

export function SourceSelect(props: SourceSelectProps) {
  const { connection, label, value, options, customOpen, onChoose, onCustom, onFocus, finding } = props
  const sources = options.filter(
    (option, i, all) => all.findIndex((other) => sourceKey(other) === sourceKey(option)) === i,
  )

  return (
    <NativeSelect
      aria-label={label}
      value={customOpen ? CUSTOM_SOURCE : value ? sourceKey(value) : ''}
      onFocus={onFocus}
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
      {finding && (
        <NativeSelectOption value="" disabled>
          Looking for sources…
        </NativeSelectOption>
      )}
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

type EntityFilterBarProps = {
  registry: Registry
  filter: EntityFilter
  onChange: (filter: EntityFilter) => void
}

/** Narrows a map to entities with or without chosen components. BRP does the filtering. */
export function EntityFilterBar({ registry, filter, onChange }: EntityFilterBarProps) {
  const [list, setList] = useState<keyof EntityFilter>('with')
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()

  function add(typePath: string) {
    // A component can't be both required and excluded, so the latest choice wins.
    const other = list === 'with' ? 'without' : 'with'
    onChange({
      [list]: filter[list].includes(typePath) ? filter[list] : [...filter[list], typePath],
      [other]: filter[other].filter((path) => path !== typePath),
    } as EntityFilter)
    setText('')
    setError(undefined)
  }

  function commit() {
    if (text.trim() === '') {
      return
    }
    const resolved = resolveComponent(registry, text.trim())
    if (resolved) {
      add(resolved)
    } else {
      setError(`Unknown component: ${text.trim()}`)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
      <span className="text-[13px] text-text-secondary">Show</span>
      <QueryChips
        registry={registry}
        query={{ ...EMPTY_QUERY, with: filter.with, without: filter.without }}
        onChange={(query) => onChange({ with: query.with, without: query.without })}
      />
      <NativeSelect
        aria-label="Filter by"
        size="sm"
        value={list}
        onChange={(event) => setList(event.target.value as keyof EntityFilter)}
      >
        <NativeSelectOption value="with">With</NativeSelectOption>
        <NativeSelectOption value="without">Without</NativeSelectOption>
      </NativeSelect>
      <ComponentPicker
        label="Filter component"
        className="max-w-72 min-w-48 flex-1"
        registry={registry}
        placeholder="Component"
        value={text}
        invalid={error !== undefined}
        onChange={(next) => {
          setText(next)
          setError(undefined)
        }}
        onPick={(type) => add(type.typePath)}
        onCommit={commit}
      />
      {error && (
        <p role="alert" className="w-full text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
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
                <span className="truncate">
                  <Highlight text={entity.name ?? entityLabel(entity.id)} search={search} />
                </span>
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
  /** Labels whose points are hidden. */
  hidden: string[]
  onToggle: (label: string) => void
}

export function TypeLegend({ types, error, count, onLoad, hidden, onToggle }: TypeLegendProps) {
  return (
    <div className="absolute top-3 right-3 flex max-w-56 flex-col gap-0.5 rounded-md bg-card/90 p-1.5">
      {types ? (
        types.legend.map(({ label, count: total }) => (
          <button
            key={label}
            type="button"
            aria-pressed={!hidden.includes(label)}
            title={hidden.includes(label) ? `Show ${label}` : `Hide ${label}`}
            className="flex items-center gap-2 rounded-sm px-1 py-0.5 text-left text-xs hover:bg-accent aria-[pressed=false]:opacity-45"
            onClick={() => onToggle(label)}
          >
            <span
              aria-hidden
              data-testid="legend-swatch"
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: `var(${categoryColor(types.legend, label)})` }}
            />
            <span className="truncate">{label}</span>
            <span className="ml-auto font-mono text-[11px] text-text-tertiary">{total}</span>
          </button>
        ))
      ) : count > AUTO_TYPE_LIMIT ? (
        <>
          <Button variant="outline" size="sm" onClick={onLoad}>
            Colour by type
          </Button>
          <p className="text-xs text-text-secondary">This can briefly pause a large app.</p>
        </>
      ) : (
        count > 0 && <p className="text-xs text-text-secondary"><LoadingText>Loading types…</LoadingText></p>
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
/** A label beside a point on the map, flipped to its left near the right edge. */
function TooltipFrame({ at, mapWidth, children }: { at: { x: number; y: number }; mapWidth: number; children: ReactNode }) {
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
      {children}
    </span>
  )
}

export function MapTooltip({ at, mapWidth, name, id, type }: MapTooltipProps) {
  return (
    <TooltipFrame at={at} mapWidth={mapWidth}>
      {name ?? 'Unnamed'} · <span className="text-primary">{entityLabel(id)}</span>
      {type ? ` · ${type}` : ''}
    </TooltipFrame>
  )
}

/** For several points drawn as one marker: how many, and that clicking shows them apart. */
export function CountTooltip({ at, mapWidth, count }: { at: { x: number; y: number }; mapWidth: number; count: number }) {
  return (
    <TooltipFrame at={at} mapWidth={mapWidth}>
      {count.toLocaleString()} entities here · click to zoom in
    </TooltipFrame>
  )
}
