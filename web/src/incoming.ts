import { api } from './api'
import { boardIn } from './bring/milanote'
import { isWeb, type Plan } from './bring/plan'
import type { Card } from './data/model'

/** What came from another app or from the browser, for the person to choose a wall for. */
export interface Incoming {
  cards: Partial<Card>[]
  /** The address of a picture, and of the page it was on. */
  picture?: string
  page?: string
  files: File[]
  /** A whole board of another app. */
  plan?: Plan
}

/** Reads /add?title=…&text=…&url=…&picture=… */
export function incomingIn(address: URL): Omit<Incoming, 'files' | 'plan'> & { shared: boolean } {
  const get = (name: string) => address.searchParams.get(name)?.trim() ?? ''
  const title = get('title').replace(/\s+/g, ' ').slice(0, 500)
  const picture = isWeb(get('picture')) ? get('picture') : undefined
  let [text, url] = [get('text').slice(0, 20_000), get('url')]
  if (!isWeb(url)) {
    // Many apps on a phone share an address as text.
    url = /https?:\/\/\S+/.exec(text)?.[0] ?? ''
    text = text.replace(url, '').trim()
  }
  const cards: Partial<Card>[] = []
  if (url && !picture)
    cards.push({ type: 'link', url, text: title || new URL(url).hostname.replace(/^www\./, ''), w: 300 })
  if (text && text !== title) cards.push({ type: 'note', text, w: 300 })
  else if (title && !url && !picture) cards.push({ type: 'note', text: title, w: 280 })
  return { cards, picture, page: url || undefined, shared: address.searchParams.has('shared') }
}

export async function takeIncoming(address: URL): Promise<Incoming | null> {
  if (address.pathname !== '/add') return null
  if (address.hash) {
    // A board is a long address, and says where its pictures are: out of the browser's history.
    history.replaceState(null, '', '/add')
    const plan = await boardIn(address.hash)
    if (plan) return { cards: [], files: [], plan }
  }
  const { shared, ...said } = incomingIn(address)
  const files: File[] = []
  if (shared && 'caches' in window) {
    const cache = await caches.open('wall-shared')
    for (const r of await cache.keys()) {
      const blob = await (await cache.match(r))!.blob()
      files.push(new File([blob], decodeURIComponent(r.url.split('/').at(-1)!), { type: blob.type }))
    }
    await caches.delete('wall-shared')
  }
  return said.cards.length || said.picture || files.length ? { ...said, files } : null
}

/** The picture at an address, brought here by the server. */
export async function fetched(address: string): Promise<File> {
  const blob = await (await api.fetchPicture(address)).blob()
  const name = decodeURIComponent(new URL(address).pathname.split('/').at(-1) ?? '')
  return new File([blob], name, { type: blob.type })
}

/** Any other file at an address, by the server too. */
export const fetchedFile = async (address: string): Promise<Blob> => (await api.fetchFile(address)).blob()
