// The URL of the app Periscope was last connected to, until Disconnect forgets it.
const STORAGE_KEY = 'periscope-connection'

export function loadSavedUrl(storage?: Storage): string | undefined {
  try {
    return (storage ?? localStorage).getItem(STORAGE_KEY) ?? undefined
  } catch {
    return undefined
  }
}

export function saveUrl(url: string, storage?: Storage) {
  try {
    ;(storage ?? localStorage).setItem(STORAGE_KEY, url)
  } catch {
    // Storage can be blocked. Connecting still works, it just isn't remembered.
  }
}

export function forgetUrl(storage?: Storage) {
  try {
    ;(storage ?? localStorage).removeItem(STORAGE_KEY)
  } catch {
    // Nothing was saved if storage is blocked.
  }
}

/** An app named in the page's own address, like `?app=http://127.0.0.1:15702`. */
export function linkedUrl(search = window.location.search): string | undefined {
  const app = new URLSearchParams(search).get('app')?.trim()
  if (!app) {
    return undefined
  }
  // Takes a bare host and port too, since that's what people type.
  return /^https?:\/\//.test(app) ? app : `http://${app}`
}

/** `search` with the app set, or taken out. Colons and slashes stay readable. */
export function withLinkedUrl(search: string, url: string | undefined) {
  const params = new URLSearchParams(search)
  params.delete('app')
  const rest = params.toString()
  const app = url === undefined ? '' : `app=${encodeURIComponent(url).replace(/%3A/g, ':').replace(/%2F/g, '/')}`
  const query = [app, rest].filter(Boolean).join('&')
  return query ? `?${query}` : ''
}

/** Names the connected app in the address, so a link to this page connects to it. */
export function setLinkedUrl(url: string | undefined) {
  const { pathname, search, hash } = window.location
  window.history.replaceState(window.history.state, '', pathname + withLinkedUrl(search, url) + hash)
}
