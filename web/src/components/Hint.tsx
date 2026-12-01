import type { ReactElement, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/**
 * Shows `text` in a tooltip while `children`, a single element, is hovered or focused.
 * For a control or a note that needs explaining. Text that's only cut short keeps the
 * browser's `title`, since tables have one in every cell.
 */
export function Hint({ text, children }: { text: ReactNode; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}
