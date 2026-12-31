// Wall's service worker: the app opens without a network. Its page comes from the network first, then from the last
// copy; its files, whose names change with their content, from the copy. The small pictures are put in their cache by
// the app (src/data/pictures.ts) and served from there. Everything else of the API always goes to the network: the
// walls themselves are in the app's own database on the device.
const SHELL = 'wall-shell-1'
const PICTURES = 'wall-pictures'

self.addEventListener('install', (e) => {
  e.waitUntil(copyApp())
  self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== PICTURES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The page names its files: a first visit is enough to open the app without a network.
async function copyApp() {
  const cache = await caches.open(SHELL)
  const page = await fetch('/')
  const text = await page.clone().text()
  await cache.put('/', page)
  const files = [...text.matchAll(/"(\/(?:assets\/[^"]+|icon[^"]*|manifest\.json))"/g)].map((m) => m[1])
  await cache.addAll([...new Set(files)])
  // The typeface is named in the stylesheet.
  for (const css of files.filter((f) => f.endsWith('.css'))) {
    const style = await (await cache.match(css)).text()
    await cache.addAll([...style.matchAll(/url\((\/assets\/[^)]+)\)/g)].map((m) => m[1]))
  }
}

// After an update, the app's files of before go.
async function forgetOld(cache, page) {
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url)
    if (/^\/assets\/.*\.(js|css)$/.test(pathname) && !page.includes(pathname)) await cache.delete(url)
  }
}

self.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/v1/pictures/')) return e.respondWith(picture(request, url))
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return
  if (url.pathname.startsWith('/assets/')) return e.respondWith(copyFirst(request))
  e.respondWith(networkFirst(request, request.mode === 'navigate' ? '/' : request))
})

async function picture(request, url) {
  const cache = await caches.open(PICTURES)
  const small = `${url.pathname}?small`
  if (url.search === '?small') return (await cache.match(small)) ?? fetch(request)
  // Without a network the small one stands in for the file.
  return fetch(request).catch(async (err) => {
    const copy = await cache.match(small)
    if (copy) return copy
    throw err
  })
}

async function copyFirst(request) {
  const cache = await caches.open(SHELL)
  const copy = await cache.match(request)
  if (copy) return copy
  const answer = await fetch(request)
  if (answer.ok) await cache.put(request, answer.clone())
  return answer
}

async function networkFirst(request, key) {
  const cache = await caches.open(SHELL)
  try {
    const answer = await fetch(request)
    if (answer.ok) {
      await cache.put(key, answer.clone())
      if (key === '/') await forgetOld(cache, await answer.clone().text())
    }
    return answer
  } catch (err) {
    const copy = await cache.match(key)
    if (copy) return copy
    throw err
  }
}
