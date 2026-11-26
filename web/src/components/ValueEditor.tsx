import { type FormEvent, useId, useMemo, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import { parseJson, stringifyJson } from '@/brp/json'
import { replaceValue, writeValue, type WriteTarget } from '@/brp/world'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import {
  type CollectionField,
  collectionRows,
  type CollectionRow,
  editableFields,
  type EditableField,
  encodeVariant,
  type EnumVariant,
  expectedVariants,
  hidesFields,
  initialDraft,
  parseCollection,
  parseDraft,
  readVariant,
  renameVariants,
  rowDraft,
  type ScalarField,
  setAt,
  shrinksList,
  wholeValueField,
} from '@/schema/edit'
import type { Registry } from '@/schema/registry'

type WriteProps = {
  /** Writes a new value for a field. */
  write: (field: EditableField, value: unknown) => Promise<unknown>
  /** Whether writing this value would reset fields hidden from serde. */
  resets: (field: EditableField, value: unknown) => boolean
  onSaved: () => void
}

type EnumEdit = { selected: string; data: string }

const RESET_WARNING = 'Saving replaces the whole value, which resets any fields hidden from serde.'

function errorText(caught: unknown) {
  return caught instanceof Error ? caught.message : String(caught)
}

function FieldError({ error }: { error?: string }) {
  return (
    error && (
      <p role="alert" className="text-xs break-all text-destructive">
        {error}
      </p>
    )
  )
}

function dataDraft(data: unknown) {
  return data === undefined ? '' : stringifyJson(data, 2)
}

function EnumEditor({ write, resets, onSaved, field }: WriteProps & { field: ScalarField & { kind: 'enum' } }) {
  const id = useId()
  const [renamed, setRenamed] = useState<EnumVariant[]>()
  // Stays unset until the user changes something, so the field can follow live updates.
  const [edit, setEdit] = useState<EnumEdit>()
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const variants = renamed ?? field.variants
  const selected = edit?.selected ?? field.current
  const data = edit?.data ?? dataDraft(readVariant(field.value)?.data)
  const variant = variants.find(({ name }) => name === selected)
  const hasData = data !== ''

  function select(name: string) {
    setError(undefined)
    setConfirming(false)
    const held = name === field.current ? readVariant(field.value)?.data : undefined
    const template = variants.find((option) => option.name === name)?.template
    setEdit({ selected: name, data: dataDraft(held ?? template) })
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    let held: unknown
    try {
      held = hasData ? parseJson(data) : undefined
    } catch {
      setError('This is not valid JSON.')
      return
    }
    const value = encodeVariant(selected, held)
    if (resets(field, value) && !confirming) {
      setConfirming(true)
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      await write(field, value)
      setEdit(undefined)
      setConfirming(false)
      onSaved()
    } catch (caught) {
      const message = errorText(caught)
      const names = expectedVariants(message)
      if (names.length > 0) {
        setRenamed(renameVariants(variants, names))
        setEdit({ selected: names.includes(field.current) ? field.current : names[0], data: '' })
        setError('This type renames its variants, so the list now shows its own names. Pick one.')
      } else {
        setError(message)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="flex flex-col gap-1" onSubmit={handleSubmit}>
      <Label htmlFor={id}>{field.label || 'Variant'}</Label>
      <div className="flex items-center gap-2">
        <NativeSelect
          id={id}
          className="min-w-0 flex-1"
          value={selected}
          onChange={(event) => select(event.target.value)}
        >
          {variants.map(({ name }) => (
            <NativeSelectOption key={name} value={name}>
              {name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button type="submit" size="sm" disabled={saving}>
          {confirming ? 'Confirm' : 'Save'}
        </Button>
      </div>
      {(hasData || variant?.template !== undefined) && (
        <Textarea
          aria-label={`${selected} data`}
          className="font-mono text-xs"
          value={data}
          onChange={(event) => {
            setEdit({ selected, data: event.target.value })
            setConfirming(false)
          }}
        />
      )}
      {confirming && <p className="text-xs text-muted-foreground">{RESET_WARNING}</p>}
      <FieldError error={error} />
    </form>
  )
}

function FieldEditor({ write, resets, onSaved, field }: WriteProps & { field: ScalarField }) {
  const id = useId()
  // Stays unset until the user types, so the field can follow live updates.
  const [edit, setEdit] = useState<string>()
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const draft = edit ?? initialDraft(field)
  const label = field.label || 'Value'
  const parsed = parseDraft(field, draft)
  const needsConfirm =
    (field.kind === 'json' && field.resetsHidden) || (parsed.ok && resets(field, parsed.value))

  async function save(text: string) {
    const next = parseDraft(field, text)
    if (!next.ok) {
      setError(next.error)
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      await write(field, next.value)
      setEdit(undefined)
      setConfirming(false)
      onSaved()
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setSaving(false)
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (needsConfirm && !confirming) {
      setConfirming(true)
      return
    }
    void save(draft)
  }

  if (field.kind === 'boolean') {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox
            id={id}
            checked={draft === 'true'}
            disabled={saving}
            onCheckedChange={(checked) => {
              const text = String(checked)
              setEdit(text)
              void save(text)
            }}
          />
          <Label htmlFor={id}>{label}</Label>
        </div>
        <FieldError error={error} />
      </div>
    )
  }

  return (
    <form className="flex flex-col gap-1" onSubmit={handleSubmit}>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-start gap-2">
        {field.kind === 'json' ? (
          <Textarea
            id={id}
            className="font-mono text-xs"
            value={draft}
            onChange={(event) => {
              setEdit(event.target.value)
              setConfirming(false)
            }}
          />
        ) : (
          <Input
            id={id}
            value={draft}
            aria-invalid={error !== undefined}
            onChange={(event) => {
              setEdit(event.target.value)
              setConfirming(false)
            }}
          />
        )}
        <Button type="submit" size="sm" disabled={saving}>
          {confirming ? 'Confirm' : 'Save'}
        </Button>
      </div>
      {needsConfirm && <p className="text-xs text-muted-foreground">{RESET_WARNING}</p>}
      <FieldError error={error} />
    </form>
  )
}

function CollectionEditor({ write, resets, onSaved, field }: WriteProps & { field: CollectionField }) {
  // Stays unset until the user changes something, so the field can follow live updates.
  const [edit, setEdit] = useState<CollectionRow[]>()
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const rows = edit ?? collectionRows(field)
  const label = field.label || 'Items'
  const parsed = parseCollection(field, rows)
  const needsConfirm = parsed.ok && resets(field, parsed.value)

  function change(next: CollectionRow[]) {
    setEdit(next)
    setError(undefined)
    setConfirming(false)
  }

  function changeRow(index: number, patch: Partial<CollectionRow>) {
    change(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    if (needsConfirm && !confirming) {
      setConfirming(true)
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      await write(field, parsed.value)
      setEdit(undefined)
      setConfirming(false)
      onSaved()
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="flex flex-col gap-1.5" onSubmit={handleSubmit} aria-label={label}>
      <Label>{label}</Label>
      {rows.length === 0 && <p className="text-xs text-text-secondary">Empty</p>}
      {rows.map((row, i) => {
        const name = `${label} ${field.kind === 'map' ? 'entry' : 'item'} ${i + 1}`
        return (
          <div key={i} className="flex items-start gap-2">
            {field.kind === 'map' && (
              <Input
                aria-label={`${name} key`}
                className="w-2/5 font-mono text-xs"
                value={row.key}
                onChange={(event) => changeRow(i, { key: event.target.value })}
              />
            )}
            {field.row.kind === 'json' ? (
              <Textarea
                aria-label={name}
                className="min-w-0 flex-1 font-mono text-xs"
                value={row.draft}
                onChange={(event) => changeRow(i, { draft: event.target.value })}
              />
            ) : (
              <Input
                aria-label={name}
                className="min-w-0 flex-1"
                value={row.draft}
                onChange={(event) => changeRow(i, { draft: event.target.value })}
              />
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Remove ${name}`}
              onClick={() => change(rows.toSpliced(i, 1))}
            >
              Remove
            </Button>
          </div>
        )
      })}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Add to ${label}`}
          onClick={() =>
            change([...rows, { key: `key${rows.length + 1}`, draft: rowDraft(field, field.template) }])
          }
        >
          Add
        </Button>
        <Button type="submit" size="sm" disabled={saving || edit === undefined}>
          {confirming ? 'Confirm' : 'Save'}
        </Button>
      </div>
      {needsConfirm && <p className="text-xs text-muted-foreground">{RESET_WARNING}</p>}
      <FieldError error={error} />
    </form>
  )
}

function Field({ field, ...props }: WriteProps & { field: EditableField }) {
  if (field.kind === 'enum') {
    return <EnumEditor field={field} {...props} />
  }
  if (field.kind === 'list' || field.kind === 'map') {
    return <CollectionEditor field={field} {...props} />
  }
  return <FieldEditor field={field} {...props} />
}

type ValueEditorProps = {
  client: BrpClient
  registry: Registry
  target: WriteTarget
  typePath: string
  value: unknown
  onSaved: () => void
}

export function ValueEditor({ client, registry, target, typePath, value, onSaved }: ValueEditorProps) {
  const immutable = registry[typePath]?.componentInfo?.mutable === false
  const fields = useMemo(
    () => (immutable ? [wholeValueField(value)] : editableFields(registry, typePath, value)),
    [immutable, registry, typePath, value],
  )
  const writeTarget = immutable && 'component' in target ? { ...target, immutable } : target

  function write(field: EditableField, next: unknown) {
    return shrinksList(field.value, next)
      ? replaceValue(client, target, setAt(value, field.keys, next))
      : writeValue(client, writeTarget, field.path, next)
  }

  function resets(field: EditableField, next: unknown) {
    return shrinksList(field.value, next) && hidesFields(registry, typePath, value)
  }

  return (
    <div className="flex flex-col gap-3">
      {immutable && (
        <p className="text-xs text-text-secondary">
          This component is immutable, so saving replaces it and runs its hooks.
        </p>
      )}
      {fields.map((field) => (
        // Keyed by place, so a draft survives live updates to the value.
        <Field
          key={`${field.kind}:${field.path}`}
          field={field}
          write={write}
          resets={resets}
          onSaved={onSaved}
        />
      ))}
    </div>
  )
}
