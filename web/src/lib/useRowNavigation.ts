import { type KeyboardEvent, useEffect, useRef, useState } from 'react'

/** Enter opens a row, l or → expands it, and h or ← collapses it. */
export type RowAction = 'open' | 'expand' | 'collapse'

type Options = {
  /** Every row that can take focus, in display order. */
  keys: string[]
  /** Where focus starts when it first enters the table, if that row is shown. */
  selected?: string
  /** Returns another row to move focus to, such as a crate from one of its resources. */
  onAction: (key: string, action: RowAction) => string | void
  /** Called when moving past the first or last row. Returns true if it brought in more rows, such as another page. */
  onEdge?: (direction: 1 | -1) => boolean
  /**
   * More keys for the focused row, such as p to pin it. Returns where focus goes if the
   * rows change, such as the first row of another page.
   */
  rowKeys?: Record<string, (key: string) => 'first' | 'last' | void>
}

const ACTIONS: Record<string, RowAction> = {
  Enter: 'open',
  ArrowRight: 'expand',
  l: 'expand',
  ArrowLeft: 'collapse',
  h: 'collapse',
}

const STEPS: Record<string, 1 | -1> = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }

/** How soon a second g must follow the first, as in Vim's gg. */
const GG_MS = 500

/**
 * The row a pending focus is waiting for, and whether it should stop waiting. A row the
 * list doesn't have isn't coming, and focusing it when it next shows up would be a surprise.
 */
export function pendingTarget(pending: 'first' | 'last' | string, keys: string[]) {
  const key = pending === 'first' ? keys[0] : pending === 'last' ? keys.at(-1) : pending
  return { key, expired: pending !== 'first' && pending !== 'last' && !keys.includes(pending) }
}

/**
 * Arrow keys, and Vim's j, k, gg, G, h and l, for moving through a table's rows, or any
 * list of rows inside `body`. Only one row is in the tab order at a time, so Tab enters
 * and leaves the list in one step.
 */
export function useRowNavigation<Body extends HTMLElement = HTMLTableSectionElement>({
  keys,
  selected,
  onAction,
  onEdge,
  rowKeys,
}: Options) {
  const body = useRef<Body>(null)
  const [current, setCurrent] = useState<string>()
  // A row to focus once it renders, after a crate expands or a page turns.
  const pending = useRef<'first' | 'last' | string>(undefined)
  const lastG = useRef(0)

  const active = [current, selected].find((key) => key !== undefined && keys.includes(key)) ?? keys[0]

  function element(key: string) {
    return body.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`)
  }

  useEffect(() => {
    if (pending.current === undefined) {
      return
    }
    const { key, expired } = pendingTarget(pending.current, keys)
    if (expired) {
      pending.current = undefined
      return
    }
    const row = key === undefined ? undefined : element(key)
    if (row) {
      pending.current = undefined
      row.focus()
    }
  })

  function focus(key: string | undefined) {
    if (key === undefined) {
      return
    }
    const row = element(key)
    if (row) {
      row.focus()
    } else {
      pending.current = key
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>, key: string) {
    // Keys pressed on a button inside the row are the button's.
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) {
      return
    }
    const index = keys.indexOf(key)
    const step = STEPS[event.key]
    const action = ACTIONS[event.key]
    const gg = event.key === 'g' && performance.now() - lastG.current < GG_MS
    lastG.current = event.key === 'g' && !gg ? performance.now() : 0

    if (step !== undefined) {
      const next = keys[index + step]
      if (next !== undefined) {
        focus(next)
      } else if (onEdge?.(step)) {
        pending.current = step === 1 ? 'first' : 'last'
      }
    } else if (event.key === 'Home' || gg) {
      focus(keys[0])
    } else if (event.key === 'End' || event.key === 'G') {
      focus(keys.at(-1))
    } else if (action !== undefined) {
      focus(onAction(key, action) ?? undefined)
    } else if (rowKeys?.[event.key]) {
      pending.current = rowKeys[event.key](key) ?? pending.current
    } else if (event.key !== 'g') {
      return
    }
    event.preventDefault()
  }

  return {
    body,
    /**
     * Moves focus to the first row, for leaving the search bar with ↓. Before any rows have
     * loaded, focus goes to the first one when it arrives, since a tab loads when it opens.
     */
    focusFirst: () => {
      if (keys.length === 0) {
        pending.current = 'first'
      } else {
        focus(keys[0])
      }
    },
    focusRow: focus,
    rowProps: (key: string) => ({
      'data-row-key': key,
      tabIndex: key === active ? 0 : -1,
      onFocus: () => setCurrent(key),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => handleKeyDown(event, key),
    }),
  }
}

/** Focuses the row a list would start from, such as the inspector's, from outside it. */
export function focusActiveRow(container: HTMLElement | null) {
  container?.querySelector<HTMLElement>('[data-row-key][tabindex="0"]')?.focus()
}
