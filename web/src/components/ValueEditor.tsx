import { type FormEvent, useId, useMemo, useState } from 'react'
import type { BrpClient } from '@/brp/client'
import { parseJson, stringifyJson } from '@/brp/json'
import { writeValue, type WriteTarget } from '@/brp/world'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import {
  editableFields,
  type EditableField,
  encodeVariant,
  expectedVariants,
  initialDraft,
  parseDraft,
  readVariant,
  renameVariants,
} from '@/schema/edit'
import type { Registry } from '@/schema/registry'

type FieldEditorProps = {
  client: BrpClient
  target: WriteTarget
  field: EditableField
  onSaved: () => void
}

type EnumEditorProps = Omit<FieldEditorProps, 'field'> & {
  field: EditableField & { kind: 'enum' }
}

function dataDraft(data: unknown) {
  return data === undefined ? '' : stringifyJson(data, 2)
}

function EnumEditor({ client, target, field, onSaved }: EnumEditorProps) {
  const id = useId()
  const [variants, setVariants] = useState(field.variants)
  const [selected, setSelected] = useState(field.current)
  const [data, setData] = useState(dataDraft(readVariant(field.value)?.data))
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const variant = variants.find(({ name }) => name === selected)
  const hasData = data !== ''

  function select(name: string) {
    setSelected(name)
    setError(undefined)
    const held = name === field.current ? readVariant(field.value)?.data : undefined
    setData(dataDraft(held ?? variants.find((option) => option.name === name)?.template))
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
    setSaving(true)
    setError(undefined)
    try {
      await writeValue(client, target, field.path, encodeVariant(selected, held))
      onSaved()
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught)
      const names = expectedVariants(message)
      if (names.length > 0) {
        const renamed = renameVariants(variants, names)
        setVariants(renamed)
        setSelected(names.includes(field.current) ? field.current : names[0])
        setData('')
        setError('This type renames its variants, so the list now shows its own names. Pick one.')
      } else {
        setError(message)
      }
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
          Save
        </Button>
      </div>
      {(hasData || variant?.template !== undefined) && (
        <Textarea
          aria-label={`${selected} data`}
          className="font-mono text-xs"
          value={data}
          onChange={(event) => setData(event.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-xs break-all text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

function FieldEditor({ client, target, field, onSaved }: FieldEditorProps) {
  const id = useId()
  const [draft, setDraft] = useState(initialDraft(field))
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const needsConfirm = field.kind === 'json' && field.resetsHidden
  const label = field.label || 'Value'

  async function save(text: string) {
    const parsed = parseDraft(field, text)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      await writeValue(client, target, field.path, parsed.value)
      onSaved()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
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
              setDraft(text)
              void save(text)
            }}
          />
          <Label htmlFor={id}>{label}</Label>
        </div>
        {error && (
          <p role="alert" className="text-xs break-all text-destructive">
            {error}
          </p>
        )}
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
              setDraft(event.target.value)
              setConfirming(false)
            }}
          />
        ) : (
          <Input
            id={id}
            value={draft}
            aria-invalid={error !== undefined}
            onChange={(event) => setDraft(event.target.value)}
          />
        )}
        <Button type="submit" size="sm" disabled={saving}>
          {confirming ? 'Confirm' : 'Save'}
        </Button>
      </div>
      {needsConfirm && (
        <p className="text-xs text-muted-foreground">
          Saving replaces the whole value, which resets any fields hidden from serde.
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs break-all text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

function Field({ field, ...props }: FieldEditorProps) {
  return field.kind === 'enum' ? (
    <EnumEditor field={field} {...props} />
  ) : (
    <FieldEditor field={field} {...props} />
  )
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
  const fields = useMemo(
    () => editableFields(registry, typePath, value),
    [registry, typePath, value],
  )

  return (
    <div className="flex flex-col gap-3">
      {fields.map((field) => (
        // The key resets a field's draft when a save or refresh changes its value.
        <Field
          key={`${field.path}:${stringifyJson(field.value)}`}
          client={client}
          target={target}
          field={field}
          onSaved={onSaved}
        />
      ))}
    </div>
  )
}
