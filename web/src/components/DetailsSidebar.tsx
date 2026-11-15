import { type ReactNode, useState } from 'react'
import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'

// Shared by every view that has one, since it's the same preference: room or details.
const OPEN_KEY = 'periscope-details-open'

function loadOpen() {
  try {
    return localStorage.getItem(OPEN_KEY) !== 'false'
  } catch {
    return true
  }
}

function saveOpen(open: boolean) {
  try {
    localStorage.setItem(OPEN_KEY, String(open))
  } catch {
    // Without storage, the sidebar opens again next time, which is harmless.
  }
}

/**
 * A narrow sidebar on the right of a view's canvas, for a few live details of what's selected.
 * Collapses to a strip, so the canvas can have the width. Remembered in this browser.
 */
export function DetailsSidebar({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(loadOpen)

  function toggle() {
    setOpen(!open)
    saveOpen(!open)
  }

  if (!open) {
    return (
      <div className="flex w-10 shrink-0 flex-col items-center border-l py-2">
        <Button variant="ghost" size="icon-sm" aria-label="Show details" title="Show details" onClick={toggle}>
          <PanelRightOpen />
        </Button>
      </div>
    )
  }

  return (
    <aside aria-label="Details" className="flex w-80 shrink-0 flex-col border-l bg-card">
      <div className="flex items-center justify-between border-b py-2 pr-2 pl-4">
        <span className="text-[13px] font-semibold">Details</span>
        <Button variant="ghost" size="icon-sm" aria-label="Hide details" title="Hide details" onClick={toggle}>
          <PanelRightClose />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  )
}
