import { Copy } from 'lucide-react'
import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'

type CopyButtonProps = { name: string; onCopy: () => void }

/** Copies a value as JSON, beside its pencil and pin. The toast says it worked. */
export function CopyButton({ name, onCopy }: CopyButtonProps) {
  return (
    <Hint text={`Copy ${name} as JSON (y)`}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Copy ${name}`}
        className="shrink-0 text-text-tertiary"
        onClick={onCopy}
      >
        <Copy />
      </Button>
    </Hint>
  )
}
