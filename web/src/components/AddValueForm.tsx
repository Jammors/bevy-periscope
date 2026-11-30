import { type FormEvent, type ReactNode, useCallback, useId, useState } from 'react'
import { parseJson, stringifyJson } from '@/brp/json'
import type { EntitySummary } from '@/brp/world'
import { EntityField } from '@/components/EntityField'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { type EntityField as EntityFieldAt, getAt, setAt } from '@/schema/edit'

type AddValueFormProps = {
  label: string
  /** Full type paths to offer, with the short name people type, and what to show under it. */
  options: { typePath: string; shortPath: string; detail?: string; group?: string }[]
  /** Finds the type for what was typed, if it is valid. */
  resolve: (text: string) => string | undefined
  template: (typePath: string) => unknown
  onAdd: (typePath: string, value: unknown) => Promise<unknown>
  onAdded: () => void
  /** Turns a BRP error into something clearer, when the form's owner knows how. */
  describeError?: (message: string) => string
  /** Keeps the type and value after adding, for something sent again and again, like an event. */
  keepValue?: boolean
  /** Something to say about the chosen type, shown under the name. */
  describe?: (typePath: string) => ReactNode
  /**
   * Picks from a dropdown of the options, in their groups, instead of typing a name. Fits a
   * short list. With `other`, the last choice opens a field to type a type that isn't listed.
   */
  dropdown?: { placeholder: string; other?: string }
  /** The chosen type's fields that hold an entity, each offered by name from `entities`. */
  entityFields?: (typePath: string) => EntityFieldAt[]
  entities?: EntitySummary[]
  /** Whether `entities` is still loading. */
  entitiesLoading?: boolean
  /** A type to start with chosen, its value filled in from the template. Change `key` to choose another. */
  initial?: string
}

const OTHER = '\u0000other'

/** Picks a type, prefills JSON from its schema, and adds it. */
export function AddValueForm(props: AddValueFormProps) {
  const { label, options, resolve, template, onAdd, onAdded, describeError, keepValue, describe, dropdown } =
    props
  const { entityFields, entities = [], entitiesLoading } = props
  const id = useId()
  const [text, setText] = useState(props.initial ?? '')
  const [json, setJson] = useState(() => {
    const chosen = props.initial === undefined ? undefined : resolve(props.initial)
    return chosen ? stringifyJson(template(chosen), 2) : ''
  })
  const [error, setError] = useState<string>()
  // Entity fields whose text names no entity, which would send whatever the value held before.
  const [unmatched, setUnmatched] = useState<string[]>([])
  // Said about those fields, and shown only while one of them still matches nothing.
  const [unmatchedError, setUnmatchedError] = useState<string>()
  // Typing a type that isn't listed, after picking "other" from the dropdown.
  const [typing, setTyping] = useState(false)
  const typePath = resolve(text)
  const groups = [...new Set(options.map(({ group }) => group ?? ''))]

  function choose(next: string) {
    setText(next)
    setError(undefined)
    const chosen = resolve(next)
    if (chosen) {
      setJson(stringifyJson(template(chosen), 2))
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!typePath) {
      setError(`Unknown type: ${text || '(empty)'}`)
      return
    }
    setUnmatchedError(undefined)
    if (unmatched.length > 0) {
      const fields = unmatched.join(' and ')
      setError(undefined)
      setUnmatchedError(
        entitiesLoading
          ? `Still loading entities to find the name typed for ${fields}. Try again in a moment.`
          : `No entity has the name typed for ${fields}. Pick one from the list.`,
      )
      return
    }
    try {
      await onAdd(typePath, parseJson(json))
      if (!keepValue) {
        setText('')
        setJson('')
      }
      setError(undefined)
      onAdded()
    } catch (caught) {
      if (caught instanceof SyntaxError) {
        setError('This is not valid JSON.')
        return
      }
      const message = caught instanceof Error ? caught.message : String(caught)
      setError(describeError ? describeError(message) : message)
    }
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
      <Label htmlFor={id}>{label}</Label>
      {dropdown ? (
        <NativeSelect
          id={id}
          value={typing ? OTHER : options.some((option) => option.typePath === text) ? text : ''}
          onChange={(event) => {
            const next = event.target.value
            setTyping(next === OTHER)
            choose(next === OTHER ? '' : next)
          }}
        >
          <NativeSelectOption value="" disabled>
            {dropdown.placeholder}
          </NativeSelectOption>
          {groups.map((group) => {
            const items = options
              .filter((option) => (option.group ?? '') === group)
              .map((option) => (
                <NativeSelectOption
                  key={option.typePath}
                  value={option.typePath}
                  title={option.detail ?? option.typePath}
                >
                  {option.shortPath}
                </NativeSelectOption>
              ))
            return group ? (
              <NativeSelectOptGroup key={group} label={group}>
                {items}
              </NativeSelectOptGroup>
            ) : (
              items
            )
          })}
          {dropdown.other && <NativeSelectOption value={OTHER}>{dropdown.other}</NativeSelectOption>}
        </NativeSelect>
      ) : (
        <datalist id={`${id}-types`}>
          {options.map((option) => (
            <option key={option.typePath} value={option.shortPath} label={option.detail ?? option.typePath} />
          ))}
        </datalist>
      )}
      {(!dropdown || typing) && (
        <Input
          id={dropdown ? undefined : id}
          aria-label={dropdown ? `${label} type name` : undefined}
          list={dropdown ? undefined : `${id}-types`}
          placeholder="Type a name"
          autoFocus={typing}
          value={text}
          onChange={(event) => choose(event.target.value)}
        />
      )}
      {typePath && (
        <>
          {describe?.(typePath)}
          <EntityFields
            fields={entityFields?.(typePath) ?? []}
            typePath={typePath}
            entities={entities}
            loading={entitiesLoading}
            json={json}
            onJsonChange={setJson}
            onUnmatched={setUnmatched}
          />
          <Textarea
            aria-label={`${label} value`}
            className="font-mono text-xs"
            value={json}
            onChange={(event) => setJson(event.target.value)}
          />
          <div>
            <Button type="submit" size="sm">
              {label}
            </Button>
          </div>
        </>
      )}
      {(error ?? (unmatched.length > 0 ? unmatchedError : undefined)) && (
        <p role="alert" className="text-xs break-all text-destructive">
          {error ?? unmatchedError}
        </p>
      )}
    </form>
  )
}

type EntityFieldsProps = {
  fields: EntityFieldAt[]
  typePath: string
  entities: EntitySummary[]
  loading?: boolean
  json: string
  onJsonChange: (json: string) => void
  onUnmatched: (update: (labels: string[]) => string[]) => void
}

/** A field per entity the value holds, which writes the picked entity's ID into the JSON. */
function EntityFields({ fields, typePath, entities, loading, json, onJsonChange, onUnmatched }: EntityFieldsProps) {
  const report = useCallback(
    (label: string, unmatched: boolean) =>
      onUnmatched((labels) => {
        if (labels.includes(label) === unmatched) return labels
        return unmatched ? [...labels, label] : labels.filter((other) => other !== label)
      }),
    [onUnmatched],
  )
  let value: unknown
  try {
    value = parseJson(json)
  } catch {
    // Picking needs JSON it can change, so the fields wait until it's valid again.
    return null
  }
  return fields.map((field) => (
    <EntityField
      // Keyed by type, so a draft doesn't carry over to another type's field.
      key={`${typePath}:${field.label}`}
      label={field.label}
      entities={entities}
      loading={loading}
      value={getAt(value, field.keys)}
      onChange={(id) => onJsonChange(stringifyJson(setAt(value, field.keys, id), 2))}
      onUnmatched={report}
    />
  ))
}
