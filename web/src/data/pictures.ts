import { standOut } from '../board/colour'
import { MB, poster, sizeOf } from './files'
import type { Limits } from '../api'
import type { DB, Waiting } from './db'
import type { Card } from './model'
import { sha256 } from './sha256'

/** What the server takes (internal/server/walls.go); anything else the browser can show is turned into one of them, and
 * what is heavy is made light. */
export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/avif'
const SMALL = 640
/** The longest side of a picture that is kept: sharp on a large screen, a tenth of what a camera makes. */
const DETAIL = 2560
/** A picture no larger than that and no heavier than this stays as it is, to the byte. */
const LIGHT = 2 * MB
const TINY = 96
const CACHE = 'wall-pictures'

export interface Added {
  picture: string
  w: number
  h: number
  colors: string[]
  /** The file as it was, when it was made light and the owner keeps those, with its bytes and kind. */
  original?: string
  size?: string
}

/** What a server takes that did not say. */
const LIMITS: Limits = { originals: false, picture: 10 * MB, file: 50 * MB, space: 0 }
/** A picture that cannot be made light enough: one that moves. */
export class TooHeavy extends Error {}

type Level = 'tiny' | 'small'

/** The pictures: their addresses, the ones this device has not sent yet, and small bitmaps for the canvas. */
export class Pictures {
  /** Told when a bitmap asked for has arrived. */
  onLoad: () => void = () => {}
  /** The small walls of the first page, which wait for pictures too. */
  readonly waiting = new Set<() => void>()
  /** How much the server takes. */
  limits = LIMITS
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

  /** Takes a file in: its size, its colours, a light version and a small one, kept here until the server has them. `own` is
   * a picture the person adds, whose original is worth keeping where the owner keeps them. */
  async add(file: Blob, own = false): Promise<Added> {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const [w, h] = [img.naturalWidth || 640, img.naturalHeight || 480]
      const kept = await light(file, img, w, h, this.limits.picture)
      const hash = await sha256(kept)
      const small = await draw(img, w, h, SMALL)
      const waiting = { hash, file: kept, small }
      await this.db.addPicture(waiting)
      this.keep(waiting)
      const added: Added = { picture: hash, w, h, colors: standOut(pixels(img)) }
      if (!own || kept === file || !this.limits.originals || file.size > this.limits.file) return added
      const original = { hash: await sha256(file), file }
      await this.db.addPicture(original)
      this.keep(original)
      const named = file instanceof File ? file : new File([file], `a.${file.type.split('/')[1]}`)
      return { ...added, original: original.hash, size: sizeOf(named) }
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

/** Whether a picture moves. To draw it would stop it. */
async function moves(file: Blob): Promise<boolean> {
  if (file.type === 'image/gif') return true
  const head = new TextDecoder('latin1').decode(await file.slice(0, 4096).arrayBuffer())
  if (file.type === 'image/webp') return head.slice(12, 16) === 'VP8X' && !!(head.charCodeAt(20) & 2)
  return file.type === 'image/png' && head.split('IDAT')[0]!.includes('acTL')
}

/** The picture that is kept of a file: the file itself when it is light, else one drawn from it. */
async function light(file: Blob, img: HTMLImageElement, w: number, h: number, most: number): Promise<Blob> {
  const taken = ACCEPT.split(',').includes(file.type)
  const fits = Math.max(w, h) <= DETAIL
  if (taken && fits && file.size <= Math.min(LIGHT, most)) return file
  if (taken && (await moves(file))) {
    if (file.size > most) throw new TooHeavy()
    return file
  }
  let drawn = await draw(img, w, h, DETAIL)
  // What is see-through is a heavy PNG in Safari.
  for (let side = DETAIL * 0.7; drawn.size > most && side > SMALL; side *= 0.7) drawn = await draw(img, w, h, side)
  return taken && fits && file.size <= Math.min(drawn.size, most) ? file : drawn
}

/** Draws a picture with its longest side at most this long. */
async function draw(img: CanvasImageSource, w: number, h: number, most: number): Promise<Blob> {
  const k = Math.min(1, most / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * k))
  canvas.height = Math.max(1, Math.round(h * k))
  const g = canvas.getContext('2d')!
  g.imageSmoothingQuality = 'high' // a large photo made small in one step is jagged otherwise
  g.drawImage(img, 0, 0, canvas.width, canvas.height)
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
