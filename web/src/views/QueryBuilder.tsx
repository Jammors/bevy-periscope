import { type FormEvent, useId, useState } from 'react'
import { X } from 'lucide-react'
import type { Connection } from '@/brp/world'
import { ComponentPicker } from '@/components/ComponentPicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { EMPTY_QUERY, OPERATORS, type Operator, type Query, type Sort, type ValueFilter } from '@/query/model'
import { canSerialize, type Registry, resolveComponent, shortName } from '@/schema/registry'

const LIVE_OPTIONS = [
  { label: 'Live: off', intervalMs: 0 },
  { label: 'Live: 1s', intervalMs: 1000 },
  { label: 'Live: 5s', intervalMs: 5000 },
]

type ListKey = 'columns' | 'with' | 'without' | 'has'

const LISTS: { key: ListKey; label: string }[] = [
  { key: 'columns', label: 'Columns' },
  { key: 'with', label: 'With' },
  { key: 'without', label: 'Without' },
  { key: 'has', label: 'Has' },
]

type ComponentListProps = {
  label: string
  registry: Registry
  values: string[]
  onChange: (values: string[]) => void
}

function ComponentList({ label, registry, values, onChange }: ComponentListProps) {
  const inputId = useId()
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)

  function addType(typePath: string) {
    onChange([...new Set([...values, typePath])])
    setText('')
    setInvalid(false)
  }

  function addTyped() {
    if (text === '') {
      return
    }
    const typePath = resolveComponent(registry, text)
    setInvalid(typePath === undefined)
    if (typePath) {
      addType(typePath)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={inputId}>{label}</Label>
      <ComponentPicker
        id={inputId}
        registry={registry}
        value={text}
        invalid={invalid}
        placeholder="Add component"
        onChange={(next) => {
          setText(next)
          setInvalid(false)
        }}
        onPick={(type) => addType(type.typePath)}
        onCommit={addTyped}
      />
      <div className="flex flex-wrap gap-1">
        {values.map((typePath) => (
          <Badge key={typePath} variant="secondary" title={typePath}>
            {shortName(registry, typePath)}
            <button
              type="button"
              aria-label={`Remove ${shortName(registry, typePath)} from ${label}`}
              onClick={() => onChange(values.filter((value) => value !== typePath))}
            >
              <X className="size-3" />
            </button>
          </Badge>
        ))}
      </div>
    </div>
  )
}

/** A filter or sort whose component is still the text the user typed. */
type FieldDraft = { component: string; path: string }

type FieldInputsProps = {
  label: string
  registry: Registry
  field: FieldDraft
  onChange: (field: FieldDraft) => void
}

function FieldInputs({ label, registry, field, onChange }: FieldInputsProps) {
  return (
    <>
      <ComponentPicker
        label={`${label} component`}
        className="min-w-32 flex-1"
        registry={registry}
        placeholder="Component"
        value={field.component}
        onChange={(component) => onChange({ ...field, component })}
        onPick={({ shortPath, typePath }) => {
          // The short name reads better, unless another crate uses it too.
          const unique = resolveComponent(registry, shortPath) === typePath
          onChange({ ...field, component: unique ? shortPath : typePath })
        }}
      />
      <Input
        aria-label={`${label} field`}
        className="min-w-24 flex-1"
        placeholder="Field, like current"
        value={field.path}
        onChange={(event) => onChange({ ...field, path: event.target.value })}
      />
    </>
  )
}

function resolveDrafts(registry: Registry, query: Query) {
  const resolve = <T extends FieldDraft>(field: T) => {
    const component = resolveComponent(registry, field.component)
    if (!component) {
      throw new Error(`Unknown component: ${field.component || '(empty)'}`)
    }
    if (!canSerialize(registry, component)) {
      throw new Error(`${field.component} has no serde support, so its values can't be read.`)
    }
    return { ...field, component }
  }
  const sort = query.sort?.component ? resolve(query.sort) : undefined
  return { ...query, filters: query.filters.map(resolve), sort }
}

type QueryBuilderProps = {
  connection: Connection
  intervalMs: number
  onIntervalChange: (intervalMs: number) => void
  onRun: (query: Query) => void
}

export function QueryBuilder({ connection, intervalMs, onIntervalChange, onRun }: QueryBuilderProps) {
  const { registry } = connection
  const [draft, setDraft] = useState<Query>(EMPTY_QUERY)
  const [error, setError] = useState<string>()
  const sort: Sort = draft.sort ?? { component: '', path: '', descending: false }

  function setFilter(index: number, change: Partial<ValueFilter>) {
    const filters = draft.filters.map((filter, i) =>
      i === index ? { ...filter, ...change } : filter,
    )
    setDraft({ ...draft, filters })
  }

  function addFilter() {
    const filter: ValueFilter = { component: '', path: '', operator: '=', value: '' }
    setDraft({ ...draft, filters: [...draft.filters, filter] })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    try {
      onRun(resolveDrafts(registry, draft))
      setError(undefined)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {LISTS.map(({ key, label }) => (
          <ComponentList
            key={key}
            label={label}
            registry={registry}
            values={draft[key]}
            onChange={(values) => setDraft({ ...draft, [key]: values })}
          />
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <Label>Value filters</Label>
        {draft.filters.map((filter, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <FieldInputs
              label="Filter"
              registry={registry}
              field={filter}
              onChange={(field) => setFilter(index, field)}
            />
            <NativeSelect
              aria-label="Filter operator"
              value={filter.operator}
              onChange={(event) =>
                setFilter(index, { operator: event.target.value as Operator })
              }
            >
              {OPERATORS.map((operator) => (
                <NativeSelectOption key={operator} value={operator}>
                  {operator}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Input
              aria-label="Filter value"
              className="min-w-24 flex-1"
              placeholder="Value"
              value={filter.value}
              onChange={(event) => setFilter(index, { value: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setDraft({ ...draft, filters: draft.filters.filter((_, i) => i !== index) })
              }
            >
              Remove
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" size="sm" onClick={addFilter}>
            Add filter
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label>Sort</Label>
        <div className="flex flex-wrap items-center gap-2">
          <FieldInputs
            label="Sort"
            registry={registry}
            field={sort}
            onChange={(field) => setDraft({ ...draft, sort: { ...sort, ...field } })}
          />
          <NativeSelect
            aria-label="Sort direction"
            value={sort.descending ? 'descending' : 'ascending'}
            onChange={(event) =>
              setDraft({
                ...draft,
                sort: { ...sort, descending: event.target.value === 'descending' },
              })
            }
          >
            <NativeSelectOption value="ascending">Ascending</NativeSelectOption>
            <NativeSelectOption value="descending">Descending</NativeSelectOption>
          </NativeSelect>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit">Run query</Button>
        <NativeSelect
          aria-label="Live refresh"
          value={intervalMs}
          onChange={(event) => onIntervalChange(Number(event.target.value))}
        >
          {LIVE_OPTIONS.map((option) => (
            <NativeSelectOption key={option.intervalMs} value={option.intervalMs}>
              {option.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </form>
  )
}
