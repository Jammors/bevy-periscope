export type NameOrder = 'none' | 'asc' | 'desc'

/** Each click on a sortable header moves to the next order, back round to unsorted. */
export const NEXT_ORDER: Record<NameOrder, NameOrder> = { none: 'asc', asc: 'desc', desc: 'none' }

// Numeric, so "Unit 2" sorts before "Unit 10", and ignoring case.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Sorts rows by name, keeping unnamed rows last in either order. 'none' keeps the given order. */
export function sortByName<T extends { name?: string }>(rows: T[], order: NameOrder): T[] {
  if (order === 'none') {
    return rows
  }
  const direction = order === 'asc' ? 1 : -1
  return rows.toSorted((a, b) => {
    if (a.name === undefined || b.name === undefined) {
      return Number(a.name === undefined) - Number(b.name === undefined)
    }
    return direction * collator.compare(a.name, b.name)
  })
}
