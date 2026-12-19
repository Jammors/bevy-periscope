import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { TooltipProvider } from '@/components/ui/tooltip'

// Ask was removed in 0.3.0. Its settings could hold a model server's API key, so don't leave
// them behind in the browser.
localStorage.removeItem('periscope-ask')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Close to the browser's own delay, so hints don't flash up while the pointer passes. */}
    <TooltipProvider delay={500}>
      <App />
    </TooltipProvider>
  </StrictMode>,
)
