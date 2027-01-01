/** Light or dark: what the device says, or what the person chose here. The tokens of index.css follow `color-scheme`. */
export type Theme = '' | 'light' | 'dark'
const KEY = 'theme'
const night = () => matchMedia('(prefers-color-scheme: dark)')
const told = new Set<() => void>()
/** What each bar of the browser is coloured with when nothing is chosen. */
const bars = new Map<HTMLMetaElement, string>()

/** A browser that keeps nothing for a page has no choice to read. */
function kept(): Theme {
  try {
    return (localStorage.getItem(KEY) ?? '') as Theme
  } catch {
    return ''
  }
}
let chosen = kept()
export const theme = () => chosen

/** Puts the choice on the page. The first time it is the one kept, before anything is drawn. */
export function setTheme(to: Theme = chosen) {
  chosen = to
  try {
    if (to) localStorage.setItem(KEY, to)
    else localStorage.removeItem(KEY)
  } catch {
    // It lasts until the page is closed.
  }
  document.documentElement.dataset.theme = to
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')]
  for (const m of metas) if (!bars.has(m)) bars.set(m, m.content)
  const one = metas.find((m) => m.media.includes(to))
  for (const m of metas) m.content = bars.get(to && one ? one : m)!
  for (const f of told) f()
}

/** Reads something of the page as it is in another theme, before anyone sees it. */
export function inTheme<T>(to: Theme, read: () => T): T {
  document.documentElement.dataset.theme = to
  try {
    return read()
  } finally {
    document.documentElement.dataset.theme = chosen
  }
}

/** Calls f when light becomes dark, or the other way, for what is drawn and not styled. */
export function onTheme(f: () => void): () => void {
  const m = night()
  m.addEventListener('change', f)
  told.add(f)
  return () => {
    m.removeEventListener('change', f)
    told.delete(f)
  }
}
