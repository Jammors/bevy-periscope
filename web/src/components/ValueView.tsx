import { cn } from '@/lib/utils'
import { useChangeCount } from '@/lib/useValueChange'

/** Text that lights up when it changes, like a value in the inspector, for a preview or a cell. */
export function ChangingText({ text, className }: { text: string; className?: string }) {
  const changes = useChangeCount(text)
  return (
    <span key={changes} className={cn(className, changes > 0 && 'ps-changed')}>
      {text}
    </span>
  )
}
