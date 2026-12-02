import {
  type ChangeEvent,
  type ComponentProps,
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ChevronDown, ChevronRight, Pencil, Plus, X } from 'lucide-react'
import type { BrpClient } from '@/brp/client'
import { replaceValue, writeValue, type WriteTarget } from '@/brp/world'
import { Dropdown } from '@/components/Dropdown'
import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { changeClass, useChangeCount, useCountUp } from '@/lib/useValueChange'
import { cn } from '@/lib/utils'
import {
  encodeVariant,
  type EnumVariant,
  expectedVariants,
  getAt,
  hidesFields,
  readVariant,
  renameVariants,
  setAt,
  shrinksList,
} from '@/schema/edit'
import type { Registry } from '@/schema/registry'
import {
  buildTree,
  type CollectionNode,
  draftOf,
  keyText,
  newKey,
  parseDraft,
  parseKey,
  type TreeNode,
} from '@/schema/tree'

// A nested collection longer than this starts folded, so one big map doesn't bury the rest.
const FOLD_AT = 20
// Long lists show this many at a time.
const PAGE_SIZE = 100

const RESET_WARNING = 'Saving replaces the whole value, which resets any fields hidden from serde.'

/** A write, ready to send once it's confirmed, if it needs to be. */
type WritePlan = { resets: boolean; run: () => Promise<unknown> }

type TreeContextValue = {
  /** Edit mode, from the pencil, which adds the controls that change a collection's shape. */
  editing: boolean
  readOnly: boolean
  prepare: (node: TreeNode, next: unknown) => WritePlan
  onSaved: () => void
}

const TreeContext = createContext<TreeContextValue>({
  editing: false,
  readOnly: true,
  prepare: () => ({ resets: false, run: async () => {} }),
  onSaved: () => {},
})

function errorText(caught: unknown) {
  return caught instanceof Error ? caught.message : String(caught)
}

/** Sends one node's writes, and holds what's shown about the last one. */
function useWrite() {
  const { prepare, onSaved } = useContext(TreeContext)
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState<WritePlan>()

  async function run(plan: WritePlan) {
    setPending(undefined)
    setSaving(true)
    setError(undefined)
    try {
      await plan.run()
      onSaved()
      return { ok: true as const }
    } catch (caught) {
      const message = errorText(caught)
      setError(message)
      return { ok: false as const, message }
    } finally {
      setSaving(false)
    }
  }

  /** Writes now, unless it would reset hidden fields, which waits for a Confirm. */
  function save(node: TreeNode, next: unknown) {
    const plan = prepare(node, next)
    if (plan.resets) {
      setPending(plan)
      return Promise.resolve({ ok: false as const, message: undefined })
    }
    return run(plan)
  }

  return {
    save,
    saving,
    error,
    setError,
    pending,
    confirm: () => pending && run(pending),
    clear: () => {
      setError(undefined)
      setPending(undefined)
    },
  }
}

type Write = ReturnType<typeof useWrite>

/** The confirmation a write may need, and what went wrong with the last one. */
function WriteStatus({ write }: { write: Write }) {
  return (
    <>
      {write.pending && (
        <div className="flex flex-wrap items-center gap-2 py-1">
          <p className="text-xs text-muted-foreground">{RESET_WARNING}</p>
          <Button type="button" size="xs" onClick={() => void write.confirm()}>
            Confirm
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={write.clear}>
            Cancel
          </Button>
        </div>
      )}
      {write.error && (
        <p role="alert" className="text-xs break-all text-destructive">
          {write.error}
        </p>
      )}
    </>
  )
}

function dataColor(node: TreeNode) {
  switch (node.kind) {
    case 'number':
      return 'text-data-number'
    case 'string':
      return 'text-data-string'
    case 'boolean':
      return 'text-data-boolean'
    case 'entity':
    case 'enum':
      return 'text-foreground'
    default:
      return typeof node.value === 'number' || typeof node.value === 'bigint'
        ? 'text-data-number'
        : typeof node.value === 'string'
          ? 'text-data-string'
          : 'text-text-tertiary'
  }
}

const VALUE_TEXT = 'font-mono text-xs/[18px] tabular-nums'
// Every editable value sits in a box, which reads as something to click, and a value as short
// as 0 is still an easy target. The box looks the same while editing, so nothing moves.
const FIELD = cn(
  // A block, not inline, so text baselines can't nudge it off its key's line.
  'flex w-fit max-w-full min-w-[8ch] items-start gap-1.5 rounded-sm bg-background/60',
  'px-1.5 py-0.5 text-left',
  // Outlined like an input, since a fill alone barely shows on the dark theme's cards.
  'ring-1 ring-border outline-none hover:ring-input focus-visible:ring-primary',
)
const BARE_INPUT = 'min-w-0 bg-transparent p-0 outline-none'

/**
 * JSON over several lines. Wrapped, its lines would lose their indentation, so it's never
 * wrapped, scrolls sideways if it must, and takes the whole row under its key.
 */
function isJsonBlock(node: TreeNode) {
  return node.kind === 'json' && draftOf(node).includes('\n')
}

/** The text of a value, lighting up when it changes. A number counts to its new value. */
function Shown({ node, text }: { node: TreeNode; text: string }) {
  const changes = useChangeCount(text)
  const counted = useCountUp(node.kind === 'number' ? node.value : text, text)
  const shown = node.kind === 'number' ? counted : text
  return (
    <span
      className={cn(
        'block w-fit max-w-full',
        node.kind === 'json' && text.includes('\n')
          ? 'min-w-0 overflow-x-auto whitespace-pre'
          : 'whitespace-pre-wrap wrap-anywhere',
        VALUE_TEXT,
        dataColor(node),
        changeClass(changes),
      )}
    >
      {shown}
    </span>
  )
}

type FieldProps = ComponentProps<'button'> & { label: string }

/** An editable value at rest: a box a click, or Enter, turns into its editor. */
function Field({ label, className, children, ...props }: FieldProps) {
  return (
    <Hint text="Click or press Enter to edit">
      <button
        type="button"
        data-value-field
        aria-label={label}
        className={cn(FIELD, 'cursor-text', className)}
        {...props}
      >
        {children}
      </button>
    </Hint>
  )
}

/** The box around an editor, the same as a Field's, so the value stays where it was. */
function editorBox(node: TreeNode, invalid: boolean, wide: boolean) {
  return cn(
    FIELD,
    VALUE_TEXT,
    dataColor(node),
    'ring-primary hover:ring-primary',
    invalid && 'ring-destructive hover:ring-destructive',
    wide && 'flex w-full',
  )
}

/** A small tag in a box, for a value edited as JSON. */
function JsonTag() {
  return <span className="shrink-0 font-sans text-[10px]/[18px] text-text-tertiary">JSON</span>
}

/**
 * Puts focus back on a value's box once its editor closes, when the editor was closed from
 * the keyboard, so ↑ and ↓ carry on from there.
 */
function useReturnFocus(active: boolean) {
  const ref = useRef<HTMLButtonElement>(null)
  const wanted = useRef(false)
  useEffect(() => {
    if (!active && wanted.current) {
      wanted.current = false
      ref.current?.focus()
    }
  }, [active])
  const request = () => {
    wanted.current = true
  }
  return [ref, request] as const
}

/** How a value reads: a string in quotes with its own line breaks, and JSON for the rest. */
function readText(node: TreeNode) {
  return node.kind === 'string' ? `"${node.value as string}"` : draftOf(node)
}

/** Text typed over several lines, rather than in one. */
function multiline(node: TreeNode) {
  const text = draftOf(node)
  return text.includes('\n') || (node.kind === 'string' && text.length > 80)
}

/** A number, string, entity or JSON value, which turns into an input where it stands. */
function Leaf({ node }: { node: TreeNode }) {
  const { readOnly } = useContext(TreeContext)
  const write = useWrite()
  // Unset until typed into.
  const [draft, setDraft] = useState<string>()
  // The value when editing began. The input holds it while the app keeps changing the value,
  // which would otherwise move under the caret and make a value that changes every frame
  // impossible to edit.
  const [frozen, setFrozen] = useState<string>()
  const [open, setOpen] = useState(false)
  // Escape blurs the input, and that blur mustn't save what Escape threw away.
  const reverting = useRef(false)
  const live = draftOf(node)
  const text = draft ?? frozen ?? live
  const active = !readOnly && (open || draft !== undefined || write.pending !== undefined)
  const [fieldRef, returnFocus] = useReturnFocus(active)
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null)

  if (readOnly) {
    return <Shown node={node} text={readText(node)} />
  }
  if (!active) {
    return (
      <Field
        ref={fieldRef}
        label={node.label || 'Value'}
        onClick={() => {
          setFrozen(live)
          setOpen(true)
        }}
      >
        <Shown node={node} text={readText(node)} />
        {node.kind === 'json' && <JsonTag />}
      </Field>
    )
  }

  async function commit() {
    if (reverting.current) {
      return
    }
    // Unchanged from where editing began: nothing to write, even if the app has moved on since.
    if (draft === undefined || draft === (frozen ?? live)) {
      close()
      return
    }
    const parsed = parseDraft(node, draft)
    if (!parsed.ok) {
      write.setError(parsed.error)
      return
    }
    const result = await write.save(node, parsed.value)
    if (result.ok) {
      close()
    }
  }

  function close() {
    setDraft(undefined)
    setFrozen(undefined)
    setOpen(false)
  }

  function revert() {
    close()
    write.clear()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const area = event.currentTarget instanceof HTMLTextAreaElement
    if (event.key === 'Enter' && (!area || event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      returnFocus()
      void commit()
    } else if (event.key === 'Escape') {
      // Only this edit, not whatever Escape would close around it.
      event.stopPropagation()
      returnFocus()
      revert()
      reverting.current = true
      event.currentTarget.blur()
      reverting.current = false
    }
  }

  const common = {
    'aria-label': node.label || 'Value',
    'aria-invalid': write.error !== undefined,
    autoFocus: true,
    disabled: write.saving,
    value: text,
    ref: input,
    onKeyDown: handleKeyDown,
    onBlur: () => void commit(),
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(event.target.value)
      write.clear()
    },
  }

  const area = node.kind === 'json' ? typeof node.value === 'object' && node.value !== null : multiline(node)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={editorBox(node, write.error !== undefined, area)}>
        {area ? (
          <Hint text="Ctrl+Enter or click away to save, Escape to undo">
            <textarea
              {...common}
              // JSON keeps its indentation, as it reads, rather than wrapping.
              wrap={node.kind === 'json' ? 'off' : undefined}
              rows={Math.min(text.split('\n').length, 20)}
              className={cn(BARE_INPUT, 'block w-full resize-y')}
            />
          </Hint>
        ) : (
          <span className="flex max-w-full items-baseline">
            {node.kind === 'string' && '"'}
            <input
              {...common}
              // Monospace, so a character is 1ch and the input fits its text, with room for the caret.
              style={{ width: `${Math.min(Math.max(text.length + 1, 6), 120)}ch` }}
              className={BARE_INPUT}
            />
            {node.kind === 'string' && '"'}
          </span>
        )}
        {node.kind === 'json' && <JsonTag />}
      </span>
      <WriteStatus write={write} />
    </div>
  )
}

/** A bool, shown as a checkbox that one click flips. */
function BooleanLeaf({ node }: { node: TreeNode }) {
  const { readOnly } = useContext(TreeContext)
  const write = useWrite()
  const checked = node.value === true
  if (readOnly) {
    return <Shown node={node} text={String(checked)} />
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-2">
        <Hint text="Click or press Enter to switch">
          {/* A value field itself, so arrow keys reach it like the tree's other fields. */}
          <Checkbox
            data-value-field
            aria-label={node.label || 'Value'}
            checked={checked}
            disabled={write.saving}
            onCheckedChange={(next) => void write.save(node, next)}
          />
        </Hint>
        <span className={cn(VALUE_TEXT, dataColor(node))}>{String(checked)}</span>
      </span>
      <WriteStatus write={write} />
    </div>
  )
}

/** An enum's variant, which a dropdown changes in place, then any data it holds. */
function EnumValue({ node }: { node: TreeNode & { kind: 'enum' } }) {
  const { readOnly } = useContext(TreeContext)
  const write = useWrite()
  const [renamed, setRenamed] = useState<EnumVariant[]>()
  const [open, setOpen] = useState(false)
  const variants = renamed ?? node.variants
  const active = !readOnly && (open || renamed !== undefined || write.pending !== undefined)
  const [fieldRef, returnFocus] = useReturnFocus(active)
  const listed = variants.some(({ name }) => name === node.current)

  async function select(name: string) {
    const held = name === node.current ? readVariant(node.value)?.data : undefined
    const data = held ?? variants.find((variant) => variant.name === name)?.template
    const result = await write.save(node, encodeVariant(name, data))
    if (result.ok) {
      setRenamed(undefined)
      returnFocus()
      setOpen(false)
      return
    }
    const names = result.message ? expectedVariants(result.message) : []
    if (names.length > 0) {
      setRenamed(renameVariants(variants, names))
      write.setError('This type renames its variants, so the list now shows its own names. Pick one.')
    }
  }

  let value: ReactNode
  if (readOnly) {
    value = <Shown node={node} text={node.current} />
  } else if (!active) {
    value = (
      <Field
        ref={fieldRef}
        label={node.label || 'Variant'}
        className="cursor-pointer"
        onClick={() => setOpen(true)}
      >
        <Shown node={node} text={node.current} />
        <ChevronDown aria-hidden className="mt-0.5 size-3 shrink-0 text-text-tertiary" />
      </Field>
    )
  } else {
    value = (
      <span className={editorBox(node, write.error !== undefined, false)}>
        <Dropdown
          aria-label={node.label || 'Variant'}
          disabled={write.saving}
          value={listed ? node.current : ''}
          placeholder={node.current}
          className="h-auto! w-full border-0! bg-transparent! p-0! ring-0! dark:bg-transparent!"
          // Opens the list straight away, since the click that got here meant to.
          defaultOpen={open && !renamed}
          onValueChange={(name) => void select(name)}
          onOpenChange={(opened, { reason }) => {
            if (opened) return
            setOpen(false)
            if (reason === 'escape-key') {
              returnFocus()
              setRenamed(undefined)
              write.clear()
            }
          }}
          options={variants.map(({ name }) => ({ value: name, label: name }))}
        />
      </span>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {value}
      <WriteStatus write={write} />
      {node.children.length > 0 && <Entries node={node} />}
    </div>
  )
}

function isCollection(node: TreeNode): node is CollectionNode {
  return node.kind === 'list' || node.kind === 'set' || node.kind === 'map'
}

/** What an item is called on its buttons, since set items have no key of their own. */
function itemName(parent: TreeNode, item: TreeNode, index: number) {
  return item.key === '' ? `${parent.label || 'Value'} item ${index + 1}` : item.label
}

/** Without the item at `index`, keeping the rest in order. */
function without(node: CollectionNode, index: number): unknown {
  if (node.kind === 'map') {
    return Object.fromEntries(Object.entries(node.value as object).filter((_, i) => i !== index))
  }
  return (node.value as unknown[]).toSpliced(index, 1)
}

/** A map key, which edit mode turns into an input that renames the entry. */
function MapKey({ node, index }: { node: CollectionNode & { kind: 'map' }; index: number }) {
  const { editing } = useContext(TreeContext)
  const write = useWrite()
  const key = node.children[index].key
  const [draft, setDraft] = useState<string>()
  // The key when the input took focus, held while the app changes it, as values are.
  const [frozen, setFrozen] = useState<string>()
  const live = keyText(node, key)
  const text = draft ?? frozen ?? live

  if (!editing || node.keyKind === 'other') {
    return <span className="text-data-key">{live}</span>
  }

  function close() {
    setDraft(undefined)
    setFrozen(undefined)
  }

  async function commit() {
    if (draft === undefined || draft === (frozen ?? live)) {
      close()
      return
    }
    const parsed = parseKey(node, draft)
    if (!parsed.ok) {
      write.setError(parsed.error)
      return
    }
    const next = parsed.value as string
    if (next !== key && node.children.some((item) => item.key === next)) {
      write.setError('That key is already in the map.')
      return
    }
    const entries = Object.entries(node.value as object).map(([k, v]) => [k === key ? next : k, v])
    const result = await write.save(node, Object.fromEntries(entries))
    if (result.ok) {
      close()
    }
  }

  return (
    <span className="flex flex-col gap-1">
      <input
        aria-label={`${itemName(node, node.children[index], index)} key`}
        aria-invalid={write.error !== undefined}
        value={text}
        style={{ width: `${Math.min(Math.max(text.length, 2), 40) + 1}ch` }}
        className={cn(
          FIELD,
          VALUE_TEXT,
          'text-data-key focus:ring-primary',
          write.error && 'ring-destructive',
        )}
        onChange={(event) => {
          setDraft(event.target.value)
          write.clear()
        }}
        onFocus={() => setFrozen(live)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit()
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            close()
            write.clear()
          }
        }}
      />
      <WriteStatus write={write} />
    </span>
  )
}

/** The structure controls on a collection's items, shown in edit mode. */
function RemoveButton({ node, index, write }: { node: CollectionNode; index: number; write: Write }) {
  return (
    <Hint text="Remove">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`Remove ${itemName(node, node.children[index], index)}`}
        // Row height, so edit mode doesn't space the rows out.
        className="size-[18px] shrink-0 text-text-tertiary hover:text-destructive"
        disabled={write.saving}
        onClick={() => void write.save(node, without(node, index))}
      >
        <X />
      </Button>
    </Hint>
  )
}

/** Whether a row holds one value to edit, rather than more rows of its own. */
function isSingleValue(node: TreeNode) {
  return !('children' in node) || (node.kind === 'enum' && node.children.length === 0)
}

/** A click anywhere on a row edits its value, so a short value isn't a small target. */
function editRow(event: MouseEvent<HTMLDivElement>) {
  // The value field included, since some, like the checkbox, aren't buttons, and a second
  // click would undo the first.
  if ((event.target as Element).closest('button, input, textarea, select, [data-value-field]')) {
    return
  }
  event.currentTarget.querySelector<HTMLElement>('[data-value-field]')?.click()
}

/** The rows of a struct, tuple, collection or enum's data, in the same grid as before editing. */
function Entries({ node }: { node: TreeNode & { children: TreeNode[] } }) {
  const { editing, readOnly } = useContext(TreeContext)
  const write = useWrite()
  const [limit, setLimit] = useState(PAGE_SIZE)
  const collection = isCollection(node) ? node : undefined
  const shown = node.children.slice(0, limit)
  const hidden = node.children.length - shown.length
  const editable = editing && !readOnly

  function add() {
    if (!collection) return
    if (collection.kind === 'map') {
      const key = newKey(collection)
      if (key !== undefined) {
        void write.save(collection, { ...(collection.value as object), [key]: collection.template })
      }
    } else {
      void write.save(collection, [...(collection.value as unknown[]), collection.template])
    }
  }

  const canAdd = collection && (collection.kind !== 'map' || newKey(collection) !== undefined)

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {node.children.length === 0 && (
        <span className={cn(VALUE_TEXT, 'text-text-tertiary')}>{node.kind === 'map' ? '{}' : '[]'}</span>
      )}
      {node.children.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {shown.map((item, i) => {
            const single = !readOnly && isSingleValue(item)
            return (
              <div
                key={item.keys.at(-1) ?? i}
                className={cn(
                  // Padded out to the side, so a highlighted row has room around its text.
                  'col-span-2 -mx-1.5 grid grid-cols-subgrid rounded-md px-1.5',
                  single && 'group/row cursor-pointer hover:bg-surface-hover',
                )}
                onClick={single ? editRow : undefined}
              >
                <dt className={cn(VALUE_TEXT, 'py-0.5 text-data-key')}>
                  {collection?.kind === 'map' ? <MapKey node={collection} index={i} /> : item.key}
                </dt>
                <dd className={cn('flex min-w-0 items-start gap-1', isJsonBlock(item) && 'col-span-2')}>
                  <div className="min-w-0 flex-1">
                    <Node node={item} />
                  </div>
                  {editable && collection && <RemoveButton node={collection} index={i} write={write} />}
                  {editable && item.clear && <ClearButton node={item} />}
                  {single && (
                    <Pencil
                      aria-hidden
                      className={cn(
                        'mt-1 size-3 shrink-0 text-text-tertiary',
                        'opacity-0 group-hover/row:opacity-100',
                      )}
                    />
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
      {hidden > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="-ml-2 w-fit text-text-secondary"
          onClick={() => setLimit(limit + PAGE_SIZE)}
        >
          Show {Math.min(hidden, PAGE_SIZE)} more of {hidden}
        </Button>
      )}
      {editable && canAdd && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={`Add to ${node.label || 'Value'}`}
          className="-ml-2 w-fit text-text-secondary"
          disabled={write.saving}
          onClick={add}
        >
          <Plus />
          Add
        </Button>
      )}
      <WriteStatus write={write} />
    </div>
  )
}

/** Sets an `Option` back to null. */
function ClearButton({ node }: { node: TreeNode }) {
  const write = useWrite()
  return (
    <span className="flex flex-col">
      <Hint text="Set to null">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={`Clear ${node.label || 'Value'}`}
          className="h-[18px] shrink-0 px-1 text-text-tertiary"
          disabled={write.saving}
          onClick={() => {
            // Written at the Option itself, not through its value.
            const option = { ...node, keys: node.clear!.keys, write: node.clear! }
            void write.save(option, null)
          }}
        >
          Clear
        </Button>
      </Hint>
      <WriteStatus write={write} />
    </span>
  )
}

/** A nested collection or struct that starts folded when it's long. */
function Foldable({ node, children }: { node: TreeNode & { children: TreeNode[] }; children: ReactNode }) {
  const long = node.keys.length > 0 && node.children.length > FOLD_AT
  const [open, setOpen] = useState(!long)
  if (open) {
    return long ? (
      <div className="flex flex-col gap-1">
        <FoldToggle node={node} open onClick={() => setOpen(false)} />
        {children}
      </div>
    ) : (
      children
    )
  }
  return <FoldToggle node={node} open={false} onClick={() => setOpen(true)} />
}

type FoldToggleProps = { node: TreeNode & { children: TreeNode[] }; open: boolean; onClick: () => void }

function FoldToggle({ node, open, onClick }: FoldToggleProps) {
  const noun = node.kind === 'map' ? 'entries' : node.kind === 'fields' ? 'fields' : 'items'
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${open ? 'Fold' : 'Unfold'} ${node.label || 'Value'}`}
      className={cn(VALUE_TEXT, 'flex w-fit items-center gap-1 text-text-tertiary hover:text-foreground')}
      onClick={onClick}
    >
      <ChevronRight className={cn('size-3', open && 'rotate-90')} />
      {node.children.length} {noun}
    </button>
  )
}

function Node({ node }: { node: TreeNode }) {
  switch (node.kind) {
    case 'boolean':
      return <BooleanLeaf node={node} />
    case 'enum':
      return <EnumValue node={node} />
    case 'fields':
    case 'list':
    case 'set':
    case 'map':
      return (
        <Foldable node={node}>
          <Entries node={node} />
        </Foldable>
      )
    default:
      return <Leaf node={node} />
  }
}

/** ↑ and ↓ move between values, leaving the rows around the tree to have the key at its ends. */
function moveBetweenValues(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  const target = event.target as HTMLElement
  if (step === 0 || !target.matches('[data-value-field]')) {
    return
  }
  const fields = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-value-field]')]
  const next = fields[fields.indexOf(target) + step]
  if (next) {
    event.preventDefault()
    event.stopPropagation()
    next.focus()
  }
}

type ValueTreeProps = {
  registry: Registry
  typePath: string
  value: unknown
  /** Shows the value without any way to change it, as for an event. */
  readOnly?: boolean
  /** Edit mode, which adds controls to add, remove and rename items in collections. */
  editing?: boolean
  /** Where writes go. Needed unless `readOnly`. */
  client?: BrpClient
  target?: WriteTarget
  onSaved?: () => void
}

/**
 * A value as a tree of keys and values, which is also how it's edited: each value sits in a
 * box that a click, or Enter, turns into an input where it stands. Each change saves on its own.
 */
export function ValueTree(props: ValueTreeProps) {
  const { registry, typePath, client, target, onSaved = () => {} } = props
  const readOnly = props.readOnly || !client || !target
  const editing = !readOnly && (props.editing ?? false)
  // What was just written, shown until the app's next read brings a new value. Until then
  // `props.value` is still the one from before the write, and every field would show it.
  const [saved, setSaved] = useState<{ before: unknown; after: unknown }>()
  const value = saved && saved.before === props.value ? saved.after : props.value
  // As they are when a write finishes, since a live update can bring a new value during it.
  const latest = useRef({ read: props.value, shown: value })
  useLayoutEffect(() => {
    latest.current = { read: props.value, shown: value }
  })
  const tree = useMemo(() => buildTree(registry, typePath, value), [registry, typePath, value])
  const immutable = registry[typePath]?.componentInfo?.mutable === false

  const context = useMemo((): TreeContextValue => {
    function prepare(node: TreeNode, next: unknown): WritePlan {
      if (!client || !target) {
        return { resets: false, run: async () => {} }
      }
      const plan = planWrite(client, target, node, next)
      return {
        resets: plan.resets,
        run: async () => {
          await plan.run()
          const { read, shown } = latest.current
          setSaved({ before: read, after: setAt(shown, node.keys, next) })
        },
      }
    }
    function planWrite(client: BrpClient, target: WriteTarget, node: TreeNode, next: unknown): WritePlan {
      const before = getAt(value, node.write.keys)
      const sent = setAt(before, node.keys.slice(node.write.keys.length), next)
      const whole = setAt(value, node.write.keys, sent)
      // Mutating an immutable component would panic in Bevy, so it's always replaced.
      if (immutable && 'component' in target) {
        return { resets: false, run: () => writeValue(client, { ...target, immutable }, '', whole) }
      }
      // BRP merges a written list into the old one, so a shorter one replaces the whole value.
      if (shrinksList(before, sent)) {
        return {
          resets: hidesFields(registry, typePath, value),
          run: () => replaceValue(client, target, whole),
        }
      }
      return {
        resets: node.kind === 'json' && node.resetsHidden,
        run: () => writeValue(client, target, node.write.path, sent),
      }
    }
    return { editing, readOnly, prepare, onSaved }
  }, [client, target, value, immutable, registry, typePath, editing, readOnly, onSaved])

  return (
    <TreeContext.Provider value={context}>
      <div className="flex min-w-0 flex-col gap-2" onKeyDown={moveBetweenValues}>
        {editing && immutable && (
          <p className="text-xs text-text-secondary">
            This component is immutable, so saving replaces it and runs its hooks.
          </p>
        )}
        <Node node={tree} />
      </div>
    </TreeContext.Provider>
  )
}
