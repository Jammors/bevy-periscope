import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { setTheme, useTheme } from '@/lib/theme'

export function ThemeToggle() {
  const theme = useTheme()
  const next = theme === 'night' ? 'day' : 'night'
  const label = `Switch to ${next} theme`
  return (
    <Button variant="outline" size="icon-lg" aria-label={label} title={label} onClick={() => setTheme(next)}>
      {theme === 'night' ? <Sun /> : <Moon />}
    </Button>
  )
}
