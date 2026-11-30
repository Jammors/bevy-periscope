import type { Tab } from '@/lib/route'

/**
 * How the header gathers the views: what's in the app, what it does, and two that stand
 * alone. A group with a label shows it above its tabs.
 */
export const VIEW_GROUPS: { label?: string; views: Tab[] }[] = [
  { views: ['home'] },
  { label: 'World', views: ['entities', 'resources', 'query', 'types'] },
  { label: 'Behaviour', views: ['systems', 'events', 'messages'] },
  { views: ['visualize'] },
]
