// Column widths in rem, not `ch`, so a list beside the inspector can add them up to size
// itself, outside the table's fonts. An ID character is a 12px Geist Mono 0, 0.45rem. A name
// character in the cells' 13px Geist averages about the same: more for capitals, less for
// narrow letters. A type name in the cells' 14px Geist Mono is 0.525rem. Either way, the
// 1.5rem is the cell's padding.

/** The Entity column, for IDs `chars` long. */
export function idColumnWidth(chars: number) {
  return `${chars * 0.45 + 1.5}rem`
}

/** The Name column, for names about `chars` long. */
export function nameColumnWidth(chars: number) {
  return `${chars * 0.45 + 1.5}rem`
}

/**
 * A column of names in monospace, for names `chars` long at `px` pixels. A Geist Mono
 * character is 0.6 of its size.
 */
export function monoNameColumnWidth(chars: number, px = 14) {
  return `${(chars * px * 0.6) / 16 + 1.5}rem`
}

/** Widths added up, for a list whose columns are all sized. */
export function totalWidth(...widths: string[]) {
  return `calc(${widths.join(' + ')})`
}
