import { type FormEvent, type KeyboardEvent, type ReactNode, useId, useState } from 'react'
import type { Connection } from '@/brp/world'
import { ComponentPicker } from '@/components/ComponentPicker'
import { QueryChips } from '@/components/QueryChips'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { EMPTY_QUERY, OPERATORS, type Operator, type Query } from '@/query/model'
import { canSerialize, type Registry, resolveComponent, shortName } from '@/schema/registry'

type ListKey = 'columns' | 'with' | 'without' | 'has'

/** What a picked component can be used for, worded as what the query does with it. */
const LIST_ACTIONS: { key: ListKey; label: string; hint: string }[] = [
  { key: 'columns', label: 'Show as a column', hint: 'Columns' },
  { key: 'with', label: 'Must have', hint: 'With' },
  { key: 'without', label: 'Must not have', hint: 'Without' },
  { key: 'has', label: 'Show if it has it', hint: 'Has, a Yes/No column' },
]

type Step = 'choose' | 'filter' | 'sort'

/** Field names to suggest, from the component's schema. Deeper paths can still be typed. */
function fieldNames(registry: Registry, typePath: string) {
  const schema = registry[typePath]
  if (schema?.properties) {
    return Object.keys(schema.properties)
  }
  return schema?.prefixItems?.map((_, index) => String(index)) ?? []
}

/** The builder never offers these, but a query must not filter or sort on unreadable values. */
function validate(registry: Registry, query: Query) {
  for (const { component } of [...query.filters, ...(query.sort ? [query.sort] : [])]) {
    if (!canSerialize(registry, component)) {
      const name = shortName(registry, component)
      throw new Error(`${name} has no serde support, so its values can't be read.`)
    }
  }
  return query
}

type QueryBuilderProps = {
  connection: Connection
  /** The query to start from, such as one opened from a link or a saved query. */
  initial?: Query
  onRun: (query: Query) => void
}

/**
 * Builds a query one component at a time: pick a component, then say what to do
 * with it. Everything stays in one column, so the eye doesn't have to travel.
 */
export function QueryBuilder({ connection, initial, onRun }: QueryBuilderProps) {
  const { registry } = connection
  const inputId = useId()
  const fieldsId = useId()
  const [draft, setDraft] = useState<Query>(initial ?? EMPTY_QUERY)
  const [text, setText] = useState('')
  const [unknown, setUnknown] = useState<string>()
  const [picked, setPicked] = useState<string>()
  const [step, setStep] = useState<Step>('choose')
  const [path, setPath] = useState('')
  const [operator, setOperator] = useState<Operator>('=')
  const [value, setValue] = useState('')
  const [descending, setDescending] = useState(false)
  const [error, setError] = useState<string>()
  const [focusRequest, setFocusRequest] = useState(0)

  function pick(typePath: string) {
    setPicked(typePath)
    setStep('choose')
    setText('')
    setUnknown(undefined)
  }

  function pickTyped() {
    const name = text.trim()
    if (name === '') {
      return
    }
    const typePath = resolveComponent(registry, name)
    if (typePath) {
      pick(typePath)
    } else {
      setUnknown(name)
    }
  }

  // Back to the picker, ready for the next component.
  function done() {
    setPicked(undefined)
    setPath('')
    setOperator('=')
    setValue('')
    setDescending(false)
    setFocusRequest((count) => count + 1)
  }

  function addTo(key: ListKey, typePath: string) {
    setDraft({ ...draft, [key]: [...new Set([...draft[key], typePath])] })
    done()
  }

  function addFilter(typePath: string) {
    const filter = { component: typePath, path: path.trim(), operator, value }
    setDraft({ ...draft, filters: [...draft.filters, filter] })
    done()
  }

  function setSort(typePath: string) {
    setDraft({ ...draft, sort: { component: typePath, path: path.trim(), descending } })
    done()
  }

  // Enter adds the filter or sort, instead of submitting the form and running the query.
  function panelKeys(onEnter?: () => void) {
    return (event: KeyboardEvent) => {
      if (event.key === 'Enter' && onEnter) {
        event.preventDefault()
        onEnter()
      } else if (event.key === 'Escape') {
        done()
      }
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    try {
      onRun(validate(registry, draft))
      setError(undefined)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  let panel: ReactNode = null
  if (picked) {
    const name = shortName(registry, picked)
    const readable = canSerialize(registry, picked)
    const fieldInput = (label: string) => (
      <Input
        autoFocus
        aria-label={`${label} field`}
        className="w-48"
        list={fieldsId}
        placeholder="Field, like current"
        value={path}
        onChange={(event) => setPath(event.target.value)}
      />
    )
    const cancel = (
      <Button type="button" variant="ghost" size="sm" onClick={done}>
        Cancel
      </Button>
    )
    panel = (
      <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3">
        <datalist id={fieldsId}>
          {fieldNames(registry, picked).map((field) => (
            <option key={field} value={field} />
          ))}
        </datalist>
        {step === 'choose' && (
          <div className="flex flex-col gap-2" onKeyDown={panelKeys()}>
            <p className="text-sm">
              What should the query do with <span className="font-mono font-medium">{name}</span>?
            </p>
            <div className="flex flex-wrap gap-2">
              {LIST_ACTIONS.map(({ key, label, hint }, index) => (
                <Button
                  key={key}
                  type="button"
                  variant="outline"
                  size="sm"
                  autoFocus={index === 0}
                  title={hint}
                  onClick={() => addTo(key, picked)}
                >
                  {label}
                </Button>
              ))}
              {readable && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => setStep('filter')}>
                    Filter on a field…
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setStep('sort')}>
                    Sort by a field…
                  </Button>
                </>
              )}
              {cancel}
            </div>
            {!readable && (
              <p className="text-[13px] text-text-secondary">
                {name} has no serde support, so its values can't be filtered or sorted.
              </p>
            )}
          </div>
        )}
        {step === 'filter' && (
          <div
            className="flex flex-wrap items-center gap-2"
            onKeyDown={panelKeys(() => addFilter(picked))}
          >
            <span className="font-mono text-sm font-medium">{name}</span>
            <span className="text-text-tertiary">.</span>
            {fieldInput('Filter')}
            <NativeSelect
              aria-label="Filter operator"
              value={operator}
              onChange={(event) => setOperator(event.target.value as Operator)}
            >
              {OPERATORS.map((option) => (
                <NativeSelectOption key={option} value={option}>
                  {option}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Input
              aria-label="Filter value"
              className="w-32"
              placeholder="Value"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <Button type="button" size="sm" onClick={() => addFilter(picked)}>
              Add filter
            </Button>
            {cancel}
          </div>
        )}
        {step === 'sort' && (
          <div className="flex flex-wrap items-center gap-2" onKeyDown={panelKeys(() => setSort(picked))}>
            <span className="font-mono text-sm font-medium">{name}</span>
            <span className="text-text-tertiary">.</span>
            {fieldInput('Sort')}
            <NativeSelect
              aria-label="Sort direction"
              value={descending ? 'descending' : 'ascending'}
              onChange={(event) => setDescending(event.target.value === 'descending')}
            >
              <NativeSelectOption value="ascending">Ascending</NativeSelectOption>
              <NativeSelectOption value="descending">Descending</NativeSelectOption>
            </NativeSelect>
            <Button type="button" size="sm" onClick={() => setSort(picked)}>
              Sort by this
            </Button>
            {cancel}
          </div>
        )}
      </div>
    )
  }

  return (
    <form className="flex max-w-2xl flex-col gap-4" onSubmit={handleSubmit}>
      <div className="flex flex-col gap-2">
        <Label htmlFor={inputId}>Add a component</Label>
        <ComponentPicker
          id={inputId}
          registry={registry}
          value={text}
          invalid={unknown !== undefined}
          placeholder="Type a component, like Health"
          onChange={(next) => {
            setText(next)
            setUnknown(undefined)
          }}
          onPick={(type) => pick(type.typePath)}
          onCommit={pickTyped}
          focusRequest={focusRequest}
        />
        {unknown !== undefined && (
          <p role="alert" className="text-sm text-destructive">
            No component is called {unknown}.
          </p>
        )}
        {panel}
      </div>

      <QueryChips query={draft} registry={registry} onChange={setDraft} />

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit">Run query</Button>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </form>
  )
}
