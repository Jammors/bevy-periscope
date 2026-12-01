import { type FormEvent, useState } from 'react'
import { ClipboardPaste } from 'lucide-react'
import {
  CHILDREN_COMPONENT,
  type Connection,
  entityLabel,
  type EntityId,
  IS_RESOURCE,
  parseEntityJson,
  spawnComponents,
} from '@/brp/world'
import { Tag } from '@/components/Console'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { shortName } from '@/schema/registry'

const LEFT_OUT: Record<string, string> = {
  [CHILDREN_COMPONENT]: 'Left out, so the children stay with their parent',
  [IS_RESOURCE]: "Left out, since it marks a resource's entity",
}

const PLACEHOLDER = `{
  "bevy_ecs::name::Name": "Player",
  "bevy_transform::components::transform::Transform": { … }
}`

/** Says what was spawned, and names any component the app refused. */
export function spawnedMessage(connection: Connection, entity: EntityId, skipped: string[]) {
  const label = entityLabel(entity)
  return skipped.length === 0
    ? `Spawned ${label}`
    : `Spawned ${label}, without ${skipped.map((typePath) => shortName(connection.registry, typePath)).join(', ')}`
}

type SpawnFromJsonProps = {
  connection: Connection
  onSpawned: (entity: EntityId) => void
  onCancel: () => void
}

/**
 * Spawns an entity from JSON, such as one copied with y, here or from another run of the app.
 * Lists the components it found before spawning, and which the app won't know.
 */
export function SpawnFromJson({ connection, onSpawned, onCancel }: SpawnFromJsonProps) {
  const { client, registry } = connection
  const toast = useToast()
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const [spawning, setSpawning] = useState(false)

  let components: Record<string, unknown> | undefined
  let invalid: string | undefined
  if (text.trim() !== '') {
    try {
      components = parseEntityJson(text)
    } catch (caught) {
      invalid = caught instanceof Error ? caught.message : String(caught)
    }
  }

  async function paste() {
    try {
      // The browser may ask permission first.
      setText(await navigator.clipboard.readText())
      setError(undefined)
    } catch {
      setError("Couldn't read the clipboard. Paste into the box instead.")
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!components) {
      return
    }
    setSpawning(true)
    try {
      const { entity, skipped } = await spawnComponents(client, components)
      toast(spawnedMessage(connection, entity, skipped), { error: skipped.length > 0 })
      onSpawned(entity)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setSpawning(false)
    }
  }

  return (
    <form className="flex flex-col gap-3 p-5" onSubmit={handleSubmit}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold">Spawn from JSON</p>
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="sm" onClick={paste}>
            <ClipboardPaste />
            Paste
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
      <p className="text-[13px] text-text-secondary">
        Components keyed by type path, as copying an entity with <Kbd>y</Kbd> writes them.
      </p>
      <Textarea
        autoFocus
        aria-label="Entity JSON"
        className="min-h-40 font-mono text-xs"
        placeholder={PLACEHOLDER}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          setError(undefined)
        }}
      />
      {components && (
        <ul aria-label="Components to spawn" className="flex flex-wrap gap-1.5">
          {Object.keys(components).map((typePath) => {
            const leftOut = LEFT_OUT[typePath]
            const unknown = registry[typePath] === undefined
            return (
              <li
                key={typePath}
                title={leftOut ?? (unknown ? "Not in this app's registry, so the app will refuse it" : typePath)}
                className="flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs"
              >
                <span className={cn('truncate', leftOut && 'text-text-tertiary line-through')}>
                  {shortName(registry, typePath)}
                </span>
                {unknown && !leftOut && <Tag alert>UNKNOWN</Tag>}
              </li>
            )
          })}
        </ul>
      )}
      {(invalid ?? error) && (
        <p role="alert" className="text-xs break-all text-destructive">
          {invalid ?? error}
        </p>
      )}
      <div>
        <Button type="submit" size="sm" disabled={!components || spawning}>
          {spawning ? 'Spawning…' : 'Spawn'}
        </Button>
      </div>
    </form>
  )
}
