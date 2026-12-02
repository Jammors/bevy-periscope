import { Fragment } from 'react'
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  Check,
  ChevronsUpDown,
  Copy,
  CornerDownLeft,
  Eye,
  House,
  Keyboard,
  Maximize2,
  PanelsTopLeft,
  Pencil,
  Pin,
  RefreshCw,
  Search,
  Sparkles,
  TextSearch,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'

type Shortcut = { keys: string[]; does: string; icon: LucideIcon }

/** Keys separated by "or" do the same thing. */
const GROUPS: { title: string; shortcuts: Shortcut[] }[] = [
  {
    title: 'Anywhere',
    shortcuts: [
      { keys: ['Ctrl K', '⌘K'], does: 'Search everything, and run commands', icon: Search },
      { keys: ['?'], does: 'Show these shortcuts', icon: Keyboard },
      { keys: ['0'], does: 'Go to Home', icon: House },
      { keys: ['1', '2', '3', '4', '5', '6', '7', '8'], does: 'Go to Entities, Resources, Query, Types, Systems, Events, Messages or Visualize, as the tabs are ordered', icon: PanelsTopLeft },
      { keys: ['/'], does: 'Search this page', icon: TextSearch },
      { keys: ['r'], does: 'Refresh Home, Entities or Resources', icon: RefreshCw },
      { keys: ['b'], does: "Switch Entities between yours and Bevy's", icon: Eye },
      { keys: ['w'], does: 'Open or close the Watch sidebar', icon: Pin },
      { keys: ['a'], does: 'Open or close Ask', icon: Sparkles },
      { keys: ['f'], does: 'Fill the screen with Systems or Visualize, or leave full screen', icon: Maximize2 },
    ],
  },
  {
    title: 'Search bar',
    shortcuts: [
      { keys: ['↓'], does: 'Move to the results', icon: ArrowDown },
      { keys: ['Enter'], does: 'Open the only match', icon: CornerDownLeft },
      { keys: ['Esc'], does: 'Clear the search, then leave it', icon: X },
    ],
  },
  {
    title: 'Tables',
    shortcuts: [
      { keys: ['j', '↓'], does: 'Next row', icon: ArrowDown },
      { keys: ['k', '↑'], does: 'Previous row', icon: ArrowUp },
      { keys: ['gg', 'Home'], does: 'First row', icon: ArrowUpToLine },
      { keys: ['G', 'End'], does: 'Last row', icon: ArrowDownToLine },
      { keys: ['Enter', 'l', '→'], does: 'Open the row or crate, or move into the open row', icon: ArrowRight },
      { keys: ['h', '←'], does: 'Close a crate, or go back to it from a resource', icon: ArrowLeft },
      { keys: ['p'], does: 'Pin the row to the Watch panel, or unpin it', icon: Pin },
      { keys: ['y'], does: 'Copy the entity or resource as JSON', icon: Copy },
      { keys: ['e'], does: 'Edit a resource', icon: Pencil },
      { keys: ['d'], does: 'Despawn an entity or remove a resource, after asking', icon: Trash2 },
      { keys: ['[', ']'], does: 'Previous or next page of entities or results', icon: ArrowLeftRight },
    ],
  },
  {
    title: 'Inspector',
    shortcuts: [
      { keys: ['j', 'k'], does: 'Next or previous component', icon: ArrowUpDown },
      { keys: ['Enter'], does: 'Open or close the component', icon: ChevronsUpDown },
      { keys: ['l', '→'], does: 'Open the component', icon: ArrowRight },
      { keys: ['h', '←'], does: 'Close the component, or go back to the table', icon: ArrowLeft },
      { keys: ['e'], does: 'Edit the component', icon: Pencil },
      { keys: ['p'], does: 'Pin the component, or unpin it', icon: Pin },
      { keys: ['y'], does: 'Copy the component as JSON', icon: Copy },
      { keys: ['d'], does: 'Remove the component, after asking', icon: Trash2 },
    ],
  },
  {
    title: 'Confirmations',
    shortcuts: [
      { keys: ['y'], does: 'Go ahead', icon: Check },
      { keys: ['n', 'Esc'], does: 'Cancel', icon: X },
    ],
  },
]

type ShortcutsDialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

/** Every keyboard shortcut, opened with ? or the keyboard button in the header. */
export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Framed like the Ctrl+K palette, which opens it, so the two read as one family. */}
      <DialogContent
        showCloseButton={false}
        className="top-[12svh] flex max-h-[76svh] translate-y-0 flex-col gap-0 overflow-hidden p-0 shadow-2xl sm:max-w-xl"
      >
        <div className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
          <Keyboard aria-hidden className="size-4.5 shrink-0 text-text-tertiary" />
          <DialogTitle className="flex-1 text-base font-normal">Keyboard shortcuts</DialogTitle>
          <Kbd>Esc</Kbd>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {GROUPS.map(({ title, shortcuts }) => (
            <section key={title} aria-label={title} className="pb-1">
              <h3 className="px-2.5 pt-2.5 pb-1.5 font-mono text-[11px] tracking-[0.08em] text-text-tertiary uppercase">
                {title}
              </h3>
              <dl>
                {shortcuts.map(({ keys, does, icon: Icon }) => (
                  // The palette's row height and highlight, so each shortcut stands apart the same way.
                  <div key={does} className="group flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 text-sm hover:bg-accent">
                    {/* First in the markup, as a <dl> needs, but drawn on the right like the palette's shortcuts. */}
                    <dt className="order-last ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1 pl-2 text-xs text-text-tertiary">
                      {keys.map((key, i) => (
                        <Fragment key={key}>
                          {i > 0 && <span>or</span>}
                          <Kbd>{key}</Kbd>
                        </Fragment>
                      ))}
                    </dt>
                    <dd className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden
                        className="grid size-7 shrink-0 place-items-center rounded-md border bg-muted/60 text-text-secondary transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground"
                      >
                        <Icon className="size-4" />
                      </span>
                      {does}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 border-t px-4 py-2.5 text-xs text-text-tertiary">
          <Kbd>?</Kbd> Shows these anywhere
        </div>
      </DialogContent>
    </Dialog>
  )
}
