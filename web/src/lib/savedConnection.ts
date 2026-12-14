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

/** Whether a URL is on this computer. */
export function isLoopback(url: string) {
  try {
    const host = new URL(url).hostname
    return host === 'localhost' || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host)
  } catch {
    return false
  }
}

/**
 * Where to start: the app to connect to straight away, if any, and the URL to show.
 * Anyone can send a link, so a linked app on another computer is only shown, and waits
 * for a click. Otherwise a link could point Periscope at any server, which would then
 * be remembered and receive whatever the user edits.
 */
export function startingApp(search?: string, storage?: Storage): { connect?: string; show?: string } {
  const saved = loadSavedUrl(storage)
  const linked = linkedUrl(search)
  if (linked === undefined) {
    return { connect: saved, show: saved }
  }
  return linked === saved || isLoopback(linked) ? { connect: linked, show: linked } : { show: linked }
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
