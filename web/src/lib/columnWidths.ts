// Column widths in rem, not `ch`, so a list beside the inspector can add them up to size
// itself, outside the table's fonts. An ID character is a 12px Geist Mono 0, 0.45rem. A name
// character in the cells' 13px Geist averages about the same: more for capitals, less for
// narrow letters. Either way, the 1.5rem is the cell's padding.

/** The Entity column, for IDs `chars` long. */
export function idColumnWidth(chars: number) {
  return `${chars * 0.45 + 1.5}rem`
}

/** The Name column, for names about `chars` long. */
export function nameColumnWidth(chars: number) {
  return `${chars * 0.45 + 1.5}rem`
}

/** Widths added up, for a list whose columns are all sized. */
export function totalWidth(...widths: string[]) {
  return `calc(${widths.join(' + ')})`
}
