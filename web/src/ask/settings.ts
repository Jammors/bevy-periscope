import { DEFAULT_SETTINGS, type LlmSettings } from '@/ask/llm'

// One for the whole browser, not per app, since the model doesn't depend on the app.
const STORAGE_KEY = 'periscope-ask'

/** Whether settings were ever saved, since until then the server's address is only a guess. */
export function hasSettings(storage?: Pick<Storage, 'getItem'>) {
  try {
    return (storage ?? localStorage).getItem(STORAGE_KEY) !== null
  } catch {
    return false
  }
}

export function loadSettings(storage?: Pick<Storage, 'getItem'>): LlmSettings {
  try {
    const saved = JSON.parse((storage ?? localStorage).getItem(STORAGE_KEY) ?? '{}')
    const text = (key: 'baseUrl' | 'model' | 'apiKey') =>
      typeof saved?.[key] === 'string' ? (saved[key] as string) : DEFAULT_SETTINGS[key]
    return {
      baseUrl: text('baseUrl'),
      model: text('model'),
      apiKey: text('apiKey'),
      thinking: typeof saved?.thinking === 'boolean' ? saved.thinking : DEFAULT_SETTINGS.thinking,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

/** Kept only in this browser. The key goes nowhere but the server it's for. */
export function saveSettings(settings: LlmSettings, storage?: Pick<Storage, 'setItem'>) {
  try {
    ;(storage ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Without storage, settings last until the page closes.
  }
}
