import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { Highlight } from '@/components/Highlight'
import { TableHead } from '@/components/ui/table'
import { type NameOrder, NEXT_ORDER } from '@/lib/sortByName'

/** The Entity column heading, sized for `chars` ID characters. Needs a `table-fixed` table. */
export function EntityIdHead({ chars }: { chars: number }) {
  return (
    // Mono like the IDs below, so `ch` measures one ID character.
    <TableHead className="font-mono" style={{ width: `calc(${chars}ch + 1.5rem)` }}>
      <span className="font-sans">Entity</span>
    </TableHead>
  )
}

const SORT_ICONS = { none: ArrowUpDown, asc: ArrowUp, desc: ArrowDown }

type NameSortHeadProps = {
  order: NameOrder
  onOrderChange: (order: NameOrder) => void
  className?: string
}

/** The Name column heading, which cycles through A to Z, Z to A and unsorted. */
export function NameSortHead({ order, onOrderChange, className }: NameSortHeadProps) {
  const SortIcon = SORT_ICONS[order]
  return (
    <TableHead
      className={className}
      aria-sort={order === 'none' ? undefined : order === 'asc' ? 'ascending' : 'descending'}
    >
      <button
        type="button"
        aria-label="Sort by name"
        className="group -mx-1.5 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 transition-colors hover:bg-surface-hover hover:text-foreground"
        onClick={() => onOrderChange(NEXT_ORDER[order])}
      >
        Name
        <SortIcon
          className={
            order === 'none' ? 'size-3.5 opacity-60 group-hover:opacity-100' : 'size-3.5 text-primary'
          }
        />
      </button>
    </TableHead>
  )
}

/** A name cell, showing Unnamed for an entity without one, and marking a search match. */
export function NameCellContent({ name, search = '' }: { name?: string; search?: string }) {
  return name === undefined ? (
    <span className="text-text-tertiary">Unnamed</span>
  ) : (
    <Highlight text={name} search={search} />
  )
}
