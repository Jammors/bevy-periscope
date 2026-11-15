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
