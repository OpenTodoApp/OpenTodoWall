// Wall's service worker: the app opens without a network. Its page comes from the network first, then from the last
// copy; its files, whose names change with their content, from the copy. The small pictures are put in their cache by
// the app (src/data/pictures.ts) and served from there. Everything else of the API always goes to the network: the
// walls themselves are in the app's own database on the device.
const SHELL = 'wall-shell-1'
const PICTURES = 'wall-pictures'
// What another app shared, until the page takes it (src/incoming.ts)
const SHARED = 'wall-shared'

self.addEventListener('install', (e) => {
  e.waitUntil(copyApp())
  self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== PICTURES && k !== SHARED).map((k) => caches.delete(k))))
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
  if (request.method === 'POST' && url.pathname === '/add' && url.origin === self.location.origin)
    return e.respondWith(shared(request))
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (/^\/api\/v1\/(g\/[\w-]+\/)?pictures\//.test(url.pathname)) return e.respondWith(picture(request, url))
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return
  if (url.pathname.startsWith('/assets/')) return e.respondWith(copyFirst(request))
  e.respondWith(networkFirst(request, request.mode === 'navigate' ? '/' : request))
})

// A phone shares to the app by sending a form: its words go in the address, its pictures in a cache.
async function shared(request) {
  const form = await request.formData()
  const to = new URLSearchParams()
  for (const name of ['title', 'text', 'url']) if (form.get(name)) to.set(name, String(form.get(name)).slice(0, 20_000))
  await caches.delete(SHARED)
  const cache = await caches.open(SHARED)
  const pictures = form.getAll('pictures').filter((f) => f instanceof File)
  await Promise.all(pictures.map((f, i) => cache.put(`/shared/${i}/${encodeURIComponent(f.name)}`, new Response(f))))
  if (pictures.length) to.set('shared', '1')
  return Response.redirect(`/add?${to}`, 303)
}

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
  let late = false
  const asked = (async () => {
    const answer = await fetch(request)
    if (answer.ok && !late) {
      await cache.put(key, answer.clone())
      if (key === '/') await forgetOld(cache, await answer.clone().text())
    }
    return answer
  })()
  const copy = await cache.match(key)
  if (!copy) return asked
  // A server at home, asked from elsewhere, is not refused but silent: the copy is not kept waiting for it. What it says
  // later is left alone, as the page that is open now needs the files of the copy.
  const soon = new Promise((ok) => setTimeout(ok, 1500))
  const answer = await Promise.race([asked.catch(() => undefined), soon])
  late = !answer
  return answer ?? copy
}
