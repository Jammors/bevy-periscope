import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { TooltipProvider } from '@/components/ui/tooltip'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Close to the browser's own delay, so hints don't flash up while the pointer passes. */}
    <TooltipProvider delay={500}>
      <App />
    </TooltipProvider>
  </StrictMode>,
)
