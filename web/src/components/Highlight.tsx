/** Shows `text` with the first match of `search` marked, ignoring case. */
export function Highlight({ text, search }: { text: string; search: string }) {
  const needle = search.trim().toLowerCase()
  const at = needle === '' ? -1 : text.toLowerCase().indexOf(needle)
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
