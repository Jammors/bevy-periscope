export const PAGE_SIZE = 50

/** Returns one page of `items`, moving `page` back in range if the list has shrunk. */
export function paginate<T>(items: T[], page: number, pageSize = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const current = Math.min(Math.max(page, 0), pageCount - 1)
  const start = current * pageSize
  return { rows: items.slice(start, start + pageSize), page: current, pageCount }
}
