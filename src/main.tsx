import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installLabHook } from './labHook'
import { bootSession } from './persistence/session'

// restore the autosave (or open a share link / start ?fresh) before the first frame
bootSession()
// `?e2e=1`: start paused and expose window.__lab to the browser tests
installLabHook(window.location.search)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
