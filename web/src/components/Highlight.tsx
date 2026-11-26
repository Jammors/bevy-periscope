import { lowerSameLength } from '@/lib/fuzzy'

/** Shows `text` with the first match of `search` marked, ignoring case. */
export function Highlight({ text, search }: { text: string; search: string }) {
  const needle = lowerSameLength(search.trim())
  const at = needle === '' ? -1 : lowerSameLength(text).indexOf(needle)
  if (at < 0) {
    return text
  }
  const end = at + needle.length
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-sm bg-transparent font-semibold text-primary">{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  )
}
