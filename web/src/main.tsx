import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Tips } from './ui/Tips'
import { App } from './App'
import { t } from './i18n'
import { feelEveryPress } from './press'
import { setTheme } from './theme'
import './index.css'

setTheme()
feelEveryPress()
document.documentElement.lang = t.language
// iOS zooms the page into a field with small letters and stays there. This stops that, and there only that: people can
// still zoom with their fingers. Elsewhere it would take their zoom away, so it is not in index.html.
if (CSS.supports('-webkit-touch-callout', 'none'))
  document.querySelector<HTMLMetaElement>('meta[name=viewport]')!.content += ', maximum-scale=1'
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Tips />
    <App />
  </StrictMode>,
)
// Browsers allow it over https, and at localhost: there the app opens without a network.
if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {})
