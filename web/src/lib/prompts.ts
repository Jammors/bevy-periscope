import { entityLabel, type EntityId } from '@/brp/world'

/** The confirmation for despawning, shared by the inspector's Despawn button and the d key on rows. */
export function despawnPrompt(entity: EntityId) {
  return {
    label: 'Despawn',
    title: `Despawn ${entityLabel(entity)}?`,
    description: "This removes the entity and its children from the running app. It can't be undone.",
  }
}
