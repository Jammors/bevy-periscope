import { useEffect, useId, useRef, useState } from 'react'
import type { EntityId, EntitySummary } from '@/brp/world'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { describeEntity, entityOption, resolveEntity } from '@/lib/entityPick'

type EntityFieldProps = {
  label: string
  entities: EntitySummary[]
  /** What the value holds now, usually a raw ID. */
  value: unknown
  onChange: (id: EntityId) => void
}

/**
 * Picks an entity for a field by name or by ID, since the raw ID a value needs is rarely
 * something anyone knows. Suggestions read like `Unit 3 · 61v0`.
 */
export function EntityField({ label, entities, value, onChange }: EntityFieldProps) {
  const id = useId()
  // Unset until typed into, so it shows whatever the value holds.
  const [draft, setDraft] = useState<string>()
  const text = draft ?? describeEntity(entities, value)
  const unmatched = draft !== undefined && draft.trim() !== '' && resolveEntity(entities, draft) === undefined
  // A name typed before the entities have loaded can't be matched yet. Remember it, and
  // match it once they arrive, or the value would keep whatever it held before.
  const waiting = useRef(false)
  useEffect(() => {
    if (!waiting.current || draft === undefined) return
    const picked = resolveEntity(entities, draft)
    if (picked !== undefined) {
      waiting.current = false
      onChange(picked)
    }
  }, [entities, draft, onChange])

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <datalist id={`${id}-entities`}>
        {entities.map((entity) => (
          <option key={String(entity.id)} value={entityOption(entity)} />
        ))}
      </datalist>
      <Input
        id={id}
        list={`${id}-entities`}
        placeholder="Type a name or an ID like 37v0"
        aria-invalid={unmatched}
        value={text}
        onChange={(event) => {
          setDraft(event.target.value)
          const picked = resolveEntity(entities, event.target.value)
          waiting.current = picked === undefined
          if (picked !== undefined) onChange(picked)
        }}
      />
      {unmatched && (
        <p className="text-xs text-text-secondary">No entity has that name. Pick one from the list.</p>
      )}
    </div>
  )
}
