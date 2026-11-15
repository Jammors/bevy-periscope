import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'

export type ConfirmProps = {
  /** The button's label, which also names the action in the dialog. */
  label: string
  title: string
  description: string
  onConfirm: () => Promise<unknown>
  onDone: () => void
}

type ConfirmDialogProps = ConfirmProps & {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The button that opens the dialog, if any. A shortcut such as d can open it instead. */
  trigger?: boolean
}

/** A key hint on a button, left out of its accessible name. */
function Hint({ children }: { children: string }) {
  return (
    <kbd aria-hidden className="rounded-sm border border-current/25 px-1 font-mono text-[11px] opacity-70">
      {children}
    </kbd>
  )
}

/** A destructive action that names its consequence, and shows why it failed. */
export function ConfirmButton(props: ConfirmProps) {
  const [open, setOpen] = useState(false)
  return <ConfirmDialog {...props} open={open} onOpenChange={setOpen} trigger />
}

/** Asks before a destructive action. Nothing happens until the action button is pressed. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { label, title, description, onConfirm, onDone, open, onOpenChange: setOpen, trigger } = props
  const [error, setError] = useState<string>()

  async function confirm() {
    setError(undefined)
    try {
      await onConfirm()
      setOpen(false)
      onDone()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {trigger && (
        <AlertDialogTrigger
          render={
            <Button variant="ghost" size="sm" className="text-text-secondary hover:text-destructive" />
          }
        >
          {label}
        </AlertDialogTrigger>
      )}
      {/* y confirms and n cancels, so a d shortcut can finish from the keyboard. */}
      <AlertDialogContent
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) {
            return
          }
          if (event.key === 'y') {
            event.preventDefault()
            void confirm()
          } else if (event.key === 'n') {
            event.preventDefault()
            setOpen(false)
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm break-all text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>
            Cancel <Hint>n</Hint>
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirm}>
            {label} <Hint>y</Hint>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
