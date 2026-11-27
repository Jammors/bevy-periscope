import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { parseJson, stringifyJson } from '@/brp/json'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'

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
}

const OTHER = '\u0000other'

/** Picks a type, prefills JSON from its schema, and adds it. */
export function AddValueForm(props: AddValueFormProps) {
  const { label, options, resolve, template, onAdd, onAdded, describeError, keepValue, describe, dropdown } =
    props
  const id = useId()
  const [text, setText] = useState('')
  const [json, setJson] = useState('')
  const [error, setError] = useState<string>()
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
      {error && (
        <p role="alert" className="text-xs break-all text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
