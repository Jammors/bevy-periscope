import { useCallback } from 'react'
import { stringifyJson } from '@/brp/json'
import { useToast } from '@/lib/toast'

/**
 * Copies a value as indented JSON and says so. `value` may be a promise, for values that are
 * read only when copied, such as a whole entity from a table row.
 */
export function useCopy() {
  const toast = useToast()
  return async (name: string, value: unknown) => {
    try {
      await navigator.clipboard.writeText(stringifyJson(await value, 2))
      toast(`Copied ${name} as JSON`)
    } catch (error) {
      toast(`Couldn't copy ${name}: ${error instanceof Error ? error.message : String(error)}`, {
        error: true,
      })
    }
  }
}

/** Copies text as it is, such as code, and says what was copied. */
export function useCopyText() {
  const toast = useToast()
  // Stable, so lists built from it, like the palette's, needn't rebuild.
  return useCallback(
    async (name: string, text: string) => {
      try {
        await navigator.clipboard.writeText(text)
        toast(`Copied ${name}`)
      } catch (error) {
        toast(`Couldn't copy ${name}: ${error instanceof Error ? error.message : String(error)}`, { error: true })
      }
    },
    [toast],
  )
}
