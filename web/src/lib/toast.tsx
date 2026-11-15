import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { Check, CircleAlert } from 'lucide-react'

const SHOW_MS = 2400

type Toast = { id: number; message: string; error?: boolean }

type Show = (message: string, options?: { error?: boolean }) => void

const ToastContext = createContext<Show | undefined>(undefined)

/** Short notes at the bottom of the page, for things done without anything else to show, like a copy. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast>()

  // Each new toast restarts the timer, and replaces the last rather than stacking.
  useEffect(() => {
    if (!toast) {
      return
    }
    const timer = setTimeout(() => setToast(undefined), SHOW_MS)
    return () => clearTimeout(timer)
  }, [toast])

  const show: Show = (message, options) =>
    setToast((current) => ({ id: (current?.id ?? 0) + 1, message, error: options?.error }))

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* Live without the status role, which the page keeps for its connection banner. */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-6 z-60 flex justify-center px-4"
      >
        {toast && (
          <p
            key={toast.id}
            className="flex max-w-lg animate-in items-center gap-2 rounded-full border bg-popover px-4 py-2 text-sm text-popover-foreground shadow-lg duration-200 fade-in-0 slide-in-from-bottom-2"
          >
            {toast.error ? (
              <CircleAlert className="size-4 shrink-0 text-destructive" />
            ) : (
              <Check className="size-4 shrink-0 text-success" />
            )}
            {toast.message}
          </p>
        )}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const show = useContext(ToastContext)
  if (!show) {
    throw new Error('useToast needs a ToastProvider')
  }
  return show
}
