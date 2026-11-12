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
