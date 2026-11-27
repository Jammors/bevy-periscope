import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { parseJson, stringifyJson } from '@/brp/json'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

type AddValueFormProps = {
  label: string
  /** Full type paths to offer, with the short name people type, and what to show under it. */
  options: { typePath: string; shortPath: string; detail?: string }[]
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
}

/** Picks a type, prefills JSON from its schema, and adds it. */
export function AddValueForm(props: AddValueFormProps) {
  const { label, options, resolve, template, onAdd, onAdded, describeError, keepValue, describe } = props
  const id = useId()
  const [text, setText] = useState('')
  const [json, setJson] = useState('')
  const [error, setError] = useState<string>()
  const typePath = resolve(text)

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
      <datalist id={`${id}-types`}>
        {options.map((option) => (
          <option key={option.typePath} value={option.shortPath} label={option.detail ?? option.typePath} />
        ))}
      </datalist>
      <Input
        id={id}
        list={`${id}-types`}
        placeholder="Type a name"
        value={text}
        onChange={(event) => choose(event.target.value)}
      />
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
