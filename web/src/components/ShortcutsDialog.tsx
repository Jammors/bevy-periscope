import { Fragment } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'

type Shortcut = { keys: string[]; does: string }

/** Keys separated by "or" do the same thing. */
const GROUPS: { title: string; shortcuts: Shortcut[] }[] = [
  {
    title: 'Anywhere',
    shortcuts: [
      { keys: ['Ctrl K', '⌘K'], does: 'Search everything, and run commands' },
      { keys: ['?'], does: 'Show these shortcuts' },
      { keys: ['0'], does: 'Go to Home' },
      { keys: ['1', '2', '3', '4', '5', '6', '7', '8'], does: 'Go to Entities, Resources, Query, Types, Systems, Events, Messages or Visualize, as the tabs are ordered' },
      { keys: ['/'], does: 'Search this page' },
      { keys: ['r'], does: 'Refresh Home, Entities or Resources' },
      { keys: ['b'], does: "Switch Entities between yours and Bevy's" },
      { keys: ['w'], does: 'Open or close the Watch sidebar' },
      { keys: ['a'], does: 'Open or close Ask' },
    ],
  },
  {
    title: 'Search bar',
    shortcuts: [
      { keys: ['↓'], does: 'Move to the results' },
      { keys: ['Enter'], does: 'Open the only match' },
      { keys: ['Esc'], does: 'Clear the search, then leave it' },
    ],
  },
  {
    title: 'Tables',
    shortcuts: [
      { keys: ['j', '↓'], does: 'Next row' },
      { keys: ['k', '↑'], does: 'Previous row' },
      { keys: ['gg', 'Home'], does: 'First row' },
      { keys: ['G', 'End'], does: 'Last row' },
      { keys: ['Enter', 'l', '→'], does: 'Open the row or crate, or move into the open row' },
      { keys: ['h', '←'], does: 'Close a crate, or go back to it from a resource' },
      { keys: ['p'], does: 'Pin the row to the Watch panel, or unpin it' },
      { keys: ['y'], does: 'Copy the entity or resource as JSON' },
      { keys: ['e'], does: 'Edit a resource' },
      { keys: ['d'], does: 'Despawn an entity or remove a resource, after asking' },
      { keys: ['[', ']'], does: 'Previous or next page of entities or results' },
    ],
  },
  {
    title: 'Inspector',
    shortcuts: [
      { keys: ['j', 'k'], does: 'Next or previous component' },
      { keys: ['Enter'], does: 'Open or close the component' },
      { keys: ['l', '→'], does: 'Open the component' },
      { keys: ['h', '←'], does: 'Close the component, or go back to the table' },
      { keys: ['e'], does: 'Edit the component' },
      { keys: ['p'], does: 'Pin the component, or unpin it' },
      { keys: ['y'], does: 'Copy the component as JSON' },
      { keys: ['d'], does: 'Remove the component, after asking' },
    ],
  },
  {
    title: 'Confirmations',
    shortcuts: [
      { keys: ['y'], does: 'Go ahead' },
      { keys: ['n', 'Esc'], does: 'Cancel' },
    ],
  },
]

type ShortcutsDialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

/** Every keyboard shortcut, opened with ? or the keyboard button in the header. */
export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85svh] flex-col overflow-y-auto p-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        {GROUPS.map(({ title, shortcuts }) => (
          <section key={title} className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-text-tertiary">{title}</h3>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5 text-sm">
              {shortcuts.map(({ keys, does }) => (
                <Fragment key={does}>
                  <dt className="flex items-center gap-1 text-xs text-text-tertiary">
                    {keys.map((key, i) => (
                      <Fragment key={key}>
                        {i > 0 && <span>or</span>}
                        <Kbd>{key}</Kbd>
                      </Fragment>
                    ))}
                  </dt>
                  <dd>{does}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  )
}
