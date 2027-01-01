import { standOut } from '../board/colour'
import { poster, sizeOf } from './files'
import type { DB, Waiting } from './db'
import type { Card } from './model'
import { sha256 } from './sha256'

/** What the server takes (internal/server/walls.go); anything else the browser can show is turned into one of them. */
export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/avif'
const SMALL = 640
const TINY = 96
const CACHE = 'wall-pictures'

export interface Added {
  picture: string
  w: number
  h: number
  colors: string[]
}

type Level = 'tiny' | 'small'

/** The pictures: their addresses, the ones this device has not sent yet, and small bitmaps for the canvas. */
export class Pictures {
  /** Told when a bitmap asked for has arrived. */
  onLoad: () => void = () => {}
  /** The small walls of the first page, which wait for pictures too. */
  readonly waiting = new Set<() => void>()
  private urls = new Map<string, { file: string; small: string }>()
  private blobs = new Map<string, { file: Blob; small?: Blob }>()
  private bitmaps: Record<Level, Map<string, ImageBitmap>> = { tiny: new Map(), small: new Map() }
  private asked = new Set<string>()
  private queue: [string, Level][] = []
  private loading = 0

  constructor(
    private readonly db: DB,
    /** Where the server has them (api.ts). */
    private readonly base = '/api/v1',
  ) {}

  async start() {
    for (const p of await this.db.pictures()) this.keep(p)
  }

  private keep({ hash, file, small }: Waiting) {
    if (this.urls.has(hash)) return
    const url = URL.createObjectURL(file)
    this.urls.set(hash, { file: url, small: small ? URL.createObjectURL(small) : url })
    this.blobs.set(hash, { file, small })
  }

  url(hash: string, small = false): string {
    const local = this.urls.get(hash)
    if (local) return small ? local.small : local.file
    return `${this.base}/pictures/${hash}${small ? '?small' : ''}`
  }

  /** Takes a file in: its size, its colours and a small version, kept here until the server has them. */
  async add(file: Blob): Promise<Added> {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const [w, h] = [img.naturalWidth || 640, img.naturalHeight || 480]
      const kept = ACCEPT.split(',').includes(file.type) ? file : await draw(img, w, h)
      const hash = await sha256(kept)
      const k = Math.min(1, SMALL / Math.max(w, h))
      const small = await draw(img, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
      const waiting = { hash, file: kept, small }
      await this.db.addPicture(waiting)
      this.keep(waiting)
      return { picture: hash, w, h, colors: standOut(pixels(img)) }
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  /** Takes a file in that is not a picture: what its card says, with a picture of it when it is a film. */
  async addFile(file: File): Promise<Partial<Card>> {
    const hash = await sha256(file)
    const waiting = { hash, file }
    await this.db.addPicture(waiting)
    this.keep(waiting)
    const card: Partial<Card> = { type: 'file', file: hash, size: sizeOf(file), text: file.name.slice(0, 500), w: 300 }
    const still = file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm)$/i.test(file.name) ? await poster(file) : null
    if (!still) return card
    const { picture, w, h, colors } = await this.add(still)
    const wide = Math.round(Math.min(420, w))
    return { ...card, picture, colors, w: wide, h: Math.round((h * wide) / w) }
  }

  /** Where a file that is not a picture is; `save` to keep it rather than look at it. */
  fileUrl(hash: string, name: string, save = false): string {
    const local = this.urls.get(hash)
    if (local) return local.file
    return `${this.base}/files/${hash}?name=${encodeURIComponent(name)}${save ? '&save' : ''}`
  }

  /** A file whole, from here or from the server. */
  async fileBlob(hash: string): Promise<Blob> {
    const local = this.blobs.get(hash)
    if (local) return local.file
    const r = await fetch(`${this.base}/files/${hash}`)
    if (!r.ok) throw new Error(`file ${r.status}`)
    return r.blob()
  }

  /** The best bitmap there is for a picture shown this many pixels wide, asking for a better one when it is not enough. */
  bitmap(hash: string, wide: number): ImageBitmap | undefined {
    const want: Level = wide > TINY * 1.3 ? 'small' : 'tiny'
    const found = this.bitmaps[want].get(hash)
    if (found) return found
    this.ask(hash, want)
    return this.bitmaps.small.get(hash) ?? this.bitmaps.tiny.get(hash)
  }

  private ask(hash: string, level: Level) {
    const key = `${level} ${hash}`
    if (this.asked.has(key)) return
    this.asked.add(key)
    this.queue.push([hash, level])
    void this.next()
  }

  private async next() {
    if (this.loading >= 6) return
    const job = this.queue.shift()
    if (!job) return
    const [hash, level] = job
    this.loading++
    try {
      const blob = await this.blob(hash)
      const map = this.bitmaps[level]
      map.set(
        hash,
        await createImageBitmap(blob, level === 'tiny' ? { resizeWidth: TINY, resizeQuality: 'medium' } : {}),
      )
      // The oldest small ones make room; a tiny one is a few kilobytes.
      if (level === 'small' && map.size > 80) {
        const [oldest] = map.keys()
        map.get(oldest!)?.close()
        map.delete(oldest!)
        this.asked.delete(`small ${oldest}`)
      }
      this.onLoad()
      for (const tell of this.waiting) tell()
    } catch {
      // Not here, and no network: asked for again in a while.
      setTimeout(() => this.asked.delete(`${level} ${hash}`), 10_000)
    } finally {
      this.loading--
      void this.next()
    }
  }

  /** A picture's file, the small one unless whole. */
  async blob(hash: string, whole = false): Promise<Blob> {
    const local = this.blobs.get(hash)
    if (local) return whole ? local.file : (local.small ?? local.file)
    const r = await fetch(this.url(hash, !whole))
    if (!r.ok) throw new Error(`picture ${r.status}`)
    return r.blob()
  }

  /** Copies the small pictures to the device, for when there is no network. Browsers allow it over https only. */
  async copy(hashes: string[]) {
    if (!('caches' in globalThis)) return
    const cache = await caches.open(CACHE)
    const here = new Set((await cache.keys()).map((r) => new URL(r.url).pathname))
    const missing = [...new Set(hashes)].filter((h) => h && !here.has(`${this.base}/pictures/${h}`))
    const work = async () => {
      for (let hash = missing.pop(); hash; hash = missing.pop()) {
        const url = `${this.base}/pictures/${hash}?small`
        const r = await fetch(url)
        if (r.ok) await cache.put(url, r)
      }
    }
    await Promise.all([work(), work(), work()])
  }

  static async forget(base = '/api/v1') {
    if (!('caches' in globalThis)) return
    const cache = await caches.open(CACHE)
    for (const r of await cache.keys())
      if (new URL(r.url).pathname.startsWith(`${base}/pictures/`)) await cache.delete(r)
  }
}

async function draw(img: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
  const as = (type: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, 0.82))
  // Safari makes no WebP and answers with a PNG: many times larger, but it keeps what is see-through.
  const blob = await as('image/webp')
  if (blob?.type === 'image/webp') return blob
  const small = (await as('image/jpeg')) ?? blob
  if (!small) throw new Error('the browser could not write the picture')
  return seeThrough(canvas) && blob ? blob : small
}

function seeThrough(canvas: HTMLCanvasElement): boolean {
  const data = pixels(canvas)
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return true
  return false
}

function pixels(img: CanvasImageSource): Uint8ClampedArray {
  const n = 48
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0, n, n)
  return g.getImageData(0, 0, n, n).data
}
