import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { t } from './i18n'
import './index.css'

document.documentElement.lang = t.language
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
// Browsers allow it over https, and at localhost: there the app opens without a network.
if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {})
