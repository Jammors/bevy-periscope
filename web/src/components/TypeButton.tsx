import { Shapes } from 'lucide-react'
import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'
import { useRoute } from '@/lib/route'

/** Opens a type's page on the Types tab, beside the other buttons on its row. */
export function TypeButton({ typePath, name }: { typePath: string; name: string }) {
  const { go } = useRoute()
  return (
    <Hint text={`About ${name}: its fields, where it is and who uses it`}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`About ${name}`}
        className="shrink-0 text-text-tertiary"
        onClick={() => go('types', { type: typePath })}
      >
        <Shapes />
      </Button>
    </Hint>
  )
}
