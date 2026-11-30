import { type FormEvent, useCallback, useState } from 'react'
import {
  type Connection,
  type EntityId,
  entityLabel,
  entityName,
  listEntities,
  setParent,
} from '@/brp/world'
import { EntityField } from '@/components/EntityField'
import { LoadingText } from '@/components/Loading'
import { Button } from '@/components/ui/button'
import { useRoute } from '@/lib/route'
import { useLoad } from '@/lib/useLoad'

/** Stands in for a load that hasn't been asked for yet. */
const waitForever = () => new Promise<never>(() => {})

type ParentRowProps = {
  connection: Connection
  entity: EntityId
  /** The entity's parent, from its ChildOf. */
  parent: EntityId | undefined
  onChanged: () => void
}

/**
 * The entity's parent, with a link to it, and controls to pick another by name or to remove
 * it. Editing ChildOf does the same, but takes an ID typed by hand.
 */
export function ParentRow({ connection, entity, parent, onChanged }: ParentRowProps) {
  const { client, registry, methods } = connection
  const canChange = methods.has('world.reparent_entities')
  const { go } = useRoute()
  const [changing, setChanging] = useState(false)
  const [picked, setPicked] = useState<EntityId>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  const loadName = useCallback(
    () => (parent === undefined ? Promise.resolve(undefined) : entityName(client, parent)),
    [client, parent],
  )
  const name = useLoad(loadName)
  // Every entity, for picking one by name, read only once asked for, as it can be a lot.
  const loadEntities = useCallback(() => listEntities(client, registry), [client, registry])
  const entities = useLoad(changing ? loadEntities : waitForever)
  const choices = (entities.data ?? []).filter(({ id, engine }) => engine === undefined && String(id) !== String(entity))

  if (parent === undefined && !canChange) {
    return null
  }

  async function save(next: EntityId | undefined) {
    setSaving(true)
    setError(undefined)
    try {
      await setParent(client, entity, next)
      setChanging(false)
      setPicked(undefined)
      onChanged()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setSaving(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (picked !== undefined) void save(picked)
  }

  function cancel() {
    setChanging(false)
    setPicked(undefined)
    setError(undefined)
  }

  return (
    <div className="flex shrink-0 flex-col gap-2 border-b px-5 py-2.5">
      <div className="flex min-h-7 items-center gap-2 text-[13px]">
        <span className="w-14 shrink-0 text-text-secondary">Parent</span>
        {parent === undefined ? (
          <span className="flex-1 text-text-tertiary">None</span>
        ) : (
          <span className="min-w-0 flex-1 truncate">
            <Button
              variant="link"
              size="sm"
              className="h-auto max-w-full p-0"
              title="Open the parent"
              onClick={() => go('entities', { entity: entityLabel(parent) })}
            >
              <span className="truncate">{name.data ?? 'Unnamed'}</span>
              <span className="font-mono text-xs text-text-tertiary">{entityLabel(parent)}</span>
            </Button>
          </span>
        )}
        {canChange && !changing && (
          <>
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setChanging(true)}>
              {parent === undefined ? 'Set parent' : 'Change parent'}
            </Button>
            {parent !== undefined && (
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => void save(undefined)}>
                Remove parent
              </Button>
            )}
          </>
        )}
      </div>
      {changing && (
        <form onSubmit={submit} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            {/* Only once the names are in, or a name typed before they arrive wouldn't resolve. */}
            {entities.data ? (
              <EntityField label="New parent" entities={choices} value={picked} onChange={setPicked} />
            ) : (
              <p className="text-xs text-text-secondary">
                <LoadingText>Listing entities…</LoadingText>
              </p>
            )}
          </div>
          <Button type="submit" size="sm" disabled={picked === undefined || saving}>
            Save
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={cancel}>
            Cancel
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
