import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installLabHook } from './labHook'
import { bootSession } from './persistence/session'
import { installThreeConsole } from './rendering/threeConsole'
import { startSimWorker } from './worker/start'

// before the first canvas exists: R3F's own deprecation warning is printed as it is made
installThreeConsole()
// restore the autosave (or open a share link / start ?fresh) before the first frame
bootSession()
// then hand it to the sim worker, which runs it from there (or keep it here, where there is none)
startSimWorker()
// `?e2e=1`: start paused and expose window.__lab to the browser tests
installLabHook(window.location.search)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
