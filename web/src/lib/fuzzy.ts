export type FuzzyMatch = { score: number; indices: number[] }

/**
 * Lowercases `text` without changing its length, so indices into it are indices into `text`.
 * Plain `toLowerCase` can grow a character, as `İ` becomes `i̇`, which shifts everything after.
 * Final `ς` becomes `σ`, as a word's last `Σ` lowercases to either depending on context.
 * Use it on both the search and the text, so they fold alike.
 */
export function lowerSameLength(text: string) {
  return Array.from(text, (char) => char.toLowerCase().slice(0, char.length).replace('ς', 'σ')).join('')
}

/** Whether a word starts at `index`: after a space or separator, or at a capital in camelCase. */
function isWordStart(text: string, index: number) {
  if (index === 0) {
    return true
  }
  const [before, at] = [text[index - 1], text[index]]
  return /[\s:_\-./]/.test(before) || (/[a-z0-9]/.test(before) && /[A-Z]/.test(at))
}

/**
 * Matches `search` against `text`, ignoring case. A run of letters scores best, more so at the
 * start or at a word. Otherwise the letters must appear in order, and score better the more
 * of them start words and the closer together they are. Shorter texts win ties.
 */
export function fuzzyMatch(search: string, text: string): FuzzyMatch | undefined {
  const needle = lowerSameLength(search.trim())
  if (needle === '') {
    return { score: 0, indices: [] }
  }
  const haystack = lowerSameLength(text)
  const lengthPenalty = text.length / 100

  const at = haystack.indexOf(needle)
  if (at !== -1) {
    // A later run at a word start, like "form" in "Transform Form", beats an earlier one mid-word.
    let start = at
    for (let i = at; i !== -1; i = haystack.indexOf(needle, i + 1)) {
      if (isWordStart(text, i)) {
        start = i
        break
      }
    }
    const bonus = start === 0 ? 100 : isWordStart(text, start) ? 80 : 60
    return {
      score: bonus - lengthPenalty,
      indices: Array.from({ length: needle.length }, (_, i) => start + i),
    }
  }

  // Each letter goes at the next word start that has it, or failing that, the next match.
  const indices: number[] = []
  let from = 0
  let score = 30
  // Spaces only separate what was typed, like "player health", so they needn't match.
  for (const char of needle.replace(/\s+/g, '')) {
    let found = -1
    for (let i = from; i < haystack.length; i++) {
      if (haystack[i] === char && isWordStart(text, i)) {
        found = i
        break
      }
    }
    if (found === -1) {
      found = haystack.indexOf(char, from)
    }
    if (found === -1) {
      return undefined
    }
    score += isWordStart(text, found) ? 2 : 0
    score -= Math.min(found - from, 10) / 2
    indices.push(found)
    from = found + 1
  }
  return { score: score - lengthPenalty, indices }
}
