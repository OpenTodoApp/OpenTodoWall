import { HEX, MARKER, widthOfInk } from './board/ink'
import { rectOf, wordsOf } from './board/geometry'
import { asMarkdown } from './board/table'
import { SMALL } from './board/text'
import { contentOf, paintAll, type Brush, type Colours, type Source } from './board/paint'
import { bare } from './board/inline'
import { partsOf } from './parts'
import { pdf, type PdfPage } from './pdf'
import type { Card } from './data/model'
import { about } from './data/files'
import type { Pictures } from './data/pictures'

/** The biggest side browsers draw without trouble; Safari on a phone draws no more than 16 million pixels at once. */
const SIDE = 8000
const PIXELS = 16_000_000

/** The pictures of a wall and of those small on it, to paint it at a scale. */
async function bitmaps(wall: string, source: Source, pictures: Pictures, scale: number) {
  const maps = new Map<string, ImageBitmap>()
  const seen = new Set<string>()
  const gather = async (id: string, depth: number): Promise<void> => {
    if (seen.has(id) || depth > 2) return
    seen.add(id)
    for (const c of source.cards(id)) {
      if (c.type === 'wall') await gather(c.to, depth + 1)
      if (c.picture && !maps.has(c.picture))
        maps.set(c.picture, await createImageBitmap(await pictures.blob(c.picture, depth === 0 && c.w * scale > 700)))
    }
  }
  await gather(wall, 0)
  return maps
}

/** A wall, then the walls in it, each once. */
function allFrom(wall: string, source: Source): string[] {
  const all = [wall]
  for (const id of all) for (const c of source.cards(id)) if (c.type === 'wall' && !all.includes(c.to)) all.push(c.to)
  return all
}

/** A whole wall as one picture. */
export async function asPicture(wall: string, source: Source, pictures: Pictures, colours: Colours): Promise<Blob> {
  const all = contentOf(source.cards(wall))
  const pad = 48
  const [w, h] = [all.w + 2 * pad, all.h + 2 * pad]
  const scale = Math.min(2, SIDE / Math.max(w, h), Math.sqrt(PIXELS / (w * h)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const maps = await bitmaps(wall, source, pictures, scale)
  const g = canvas.getContext('2d')!
  g.fillStyle = colours.canvas
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.scale(scale, scale)
  g.translate(pad - all.x, pad - all.y)
  paintAll({ g, scale, colours, source, pictures: { bitmap: (hash) => maps.get(hash) } }, wall)
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'))
  for (const m of maps.values()) m.close()
  if (!blob) throw new Error('the browser could not write the picture')
  return blob
}

/** What a PDF has at most on a side, in points, and how many pixels of the wall go in a point. */
const PAPER = 14_400
const POINT = 0.75
/** A page is painted in pieces of this many pixels, which every phone can draw, and in no more than so many of them. */
const PIECE = 2048
const PIECES = 24

/** A wall and the walls in it as a PDF, a page for each: sharp, with words that are found and copied, and doors and links
 * that open. On paper it is always light. */
export async function asPdf(wall: string, source: Source, pictures: Pictures, colours: Colours): Promise<Blob> {
  const walls = allFrom(wall, source)
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const pages: PdfPage[] = []
  for (const id of walls) {
    const cards = source.cards(id)
    const all = cards.length ? contentOf(cards) : { x: 0, y: 0, w: 600, h: 400 }
    const pad = 48
    const [w, h] = [all.w + 2 * pad, all.h + 2 * pad]
    const k = Math.min(POINT, PAPER / Math.max(w, h))
    const scale = Math.min(2, Math.sqrt((PIECES * PIECE * PIECE) / (w * h)))
    const maps = await bitmaps(id, source, pictures, scale)
    const brush: Brush = { g, scale, colours, source, pictures: { bitmap: (hash) => maps.get(hash) } }
    const page: PdfPage = { w: w * k, h: h * k, pictures: [], words: [], links: [] }
    const step = PIECE / scale
    for (let y = 0; y < h; y += step)
      for (let x = 0; x < w; x += step) {
        // A little more than its place, so that no light comes through between two pieces.
        const [pw, ph] = [Math.min(step + 1, w - x), Math.min(step + 1, h - y)]
        canvas.width = Math.ceil(pw * scale)
        canvas.height = Math.ceil(ph * scale)
        g.fillStyle = colours.canvas
        g.fillRect(0, 0, canvas.width, canvas.height)
        g.scale(scale, scale)
        g.translate(pad - all.x - x, pad - all.y - y)
        paintAll(brush, id)
        const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9))
        if (!blob) throw new Error('the browser could not write the picture')
        page.pictures.push({
          jpeg: new Uint8Array(await blob.arrayBuffer()),
          px: [canvas.width, canvas.height],
          x: x * k,
          y: y * k,
          w: (canvas.width / scale) * k,
          h: (canvas.height / scale) * k,
        })
      }
    for (const m of maps.values()) m.close()
    // Painted once more, only to hear which words go where. What is on a wall inside has a page of its own.
    canvas.width = canvas.height = 1
    g.fillText = (text, x, y) => {
      const said = text.trimEnd()
      if (!said) return
      const width = g.measureText(said).width
      const left = g.textAlign === 'center' ? x - width / 2 : g.textAlign === 'end' ? x - width : x
      const size = Number(/([\d.]+)px/.exec(g.font)?.[1] ?? 14)
      page.words.push({
        text: said,
        x: (left - all.x + pad) * k,
        y: (y - all.y + pad) * k,
        w: width * k,
        size: size * k,
      })
    }
    paintAll({ ...brush, scale: 1, pictures: { bitmap: () => undefined } }, id, 2)
    delete (g as Partial<typeof g>).fillText
    for (const c of cards) {
      const to = c.type === 'wall' ? walls.indexOf(c.to) : /^https?:/.test(c.url) ? c.url : -1
      if (to === -1) continue
      const r = rectOf(c)
      page.links.push({ x: (r.x - all.x + pad) * k, y: (r.y - all.y + pad) * k, w: r.w * k, h: r.h * k, to })
    }
    pages.push(page)
  }
  g.font = '100px Helvetica, Arial, sans-serif'
  return pdf(pages, source.title(wall), (text) => g.measureText(text).width / 100)
}

/** The files that go with walls written out, each once, and the names the walls have. */
function keeper(source: Source, pictures: Pictures) {
  const files = new Map<string, Uint8Array>()
  const names = new Map<string, string>()
  const taken = new Set<string>()
  const keep = async (file: string, blob: () => Promise<Blob>) => {
    if (!files.has(file)) files.set(file, new Uint8Array(await (await blob()).arrayBuffer()))
    return file
  }
  return {
    files,
    write: (name: string, text: string) => files.set(name, new TextEncoder().encode(text)),
    nameOf(id: string) {
      let name = names.get(id)
      if (!name) {
        const base = fileName(source.title(id))
        name = base
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`
        taken.add(name.toLowerCase())
        names.set(id, name)
      }
      return name
    },
    async picture(c: Card) {
      if (c.original)
        return keep(`pictures/${c.original.slice(0, 16)}.${about(c).kind || 'jpg'}`, () =>
          pictures.fileBlob(c.original),
        )
      const blob = await pictures.blob(c.picture, true)
      const kind = blob.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'
      return keep(`pictures/${c.picture.slice(0, 16)}.${kind}`, () => Promise.resolve(blob))
    },
    file: (c: Card) =>
      keep(`files/${c.file.slice(0, 8)} ${about(c).name.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')}`, () =>
        pictures.fileBlob(c.file),
      ),
    ink(c: Card) {
      const [w, h] = c.size.split(' ')
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><path d="${c.path.replace(/[^MLQ\d. -]/g, '')}" fill="none" stroke="${HEX[c.color] ?? HEX['']}" stroke-width="${widthOfInk(c)}" stroke-linecap="round" stroke-linejoin="round"${c.stroke === 'marker' ? ` opacity="${MARKER}"` : ''}/></svg>`
      return keep(`pictures/${c.id}.svg`, () => Promise.resolve(new Blob([svg])))
    },
  }
}

/** The words of a card as Markdown has them: boxes are items of a list. */
const inMarkdown = (text: string) => text.replaceAll(SMALL, '').replace(/^\[( |x)\] /gim, '- [$1] ')

/** A wall and the walls in it as Markdown, a page for each, read section by section: one file when there is nothing else. */
export async function asPages(wall: string, source: Source, pictures: Pictures): Promise<{ blob: Blob; kind: string }> {
  const to = keeper(source, pictures)
  /** An address as Markdown takes it: a space or a bracket in it would end it. */
  const closed = (url: string) => url.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
  const at = (file: string) => closed(file.split('/').map(encodeURIComponent).join('/'))
  const said = async (c: Card): Promise<string> => {
    switch (c.type) {
      case 'image':
        return `![${bare(c.caption).replace(/[\n[\]]/g, ' ')}](${at(await to.picture(c))})`
      case 'ink':
        return `![](${at(await to.ink(c))})`
      case 'file':
        return c.file ? `[${about(c).name}](${at(await to.file(c))})` : about(c).name
      case 'wall':
        return `[${source.title(c.to)}](${at(`${to.nameOf(c.to)}.md`)})`
      case 'link':
        return c.text ? `[${bare(c.text).replace(/[\n[\]]/g, ' ')}](${closed(c.url)})` : `<${c.url}>`
      case 'palette':
        return c.colors.map((o) => `\`${o}\``).join(' ')
      case 'table':
        return asMarkdown(c.text)
      case 'task':
        return `- [${c.done ? 'x' : ' '}] ${c.text}`
      default:
        // The name of the wall is the first headline, a section the second.
        return inMarkdown(c.text).replace(/^# /gm, '### ')
    }
  }
  for (const id of allFrom(wall, source)) {
    const page = [`# ${source.title(id)}`]
    for (const { zone, blocks } of partsOf(source.cards(id))) {
      if (zone) page.push(`## ${zone.text}`)
      for (const c of blocks.flat()) page.push(await said(c))
    }
    to.write(`${to.nameOf(id)}.md`, `${page.filter((p) => p.trim()).join('\n\n')}\n`)
  }
  const [only, more] = [...to.files.values()]
  return more
    ? { blob: zip(to.files), kind: 'zip' }
    : { blob: new Blob([only as Uint8Array<ArrayBuffer>], { type: 'text/markdown' }), kind: 'md' }
}

/** A wall and the walls in it, as JSON Canvas files (jsoncanvas.org) with their pictures, as Obsidian and others open. */
export async function asCanvas(wall: string, source: Source, pictures: Pictures): Promise<Blob> {
  const to = keeper(source, pictures)
  for (const id of allFrom(wall, source)) {
    const nodes: object[] = []
    for (const c of source.cards(id)) {
      const r = rectOf(c)
      const box = { id: c.id, x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) }
      if (c.type === 'image') nodes.push({ ...box, type: 'file', file: await to.picture(c) })
      else if (c.type === 'file' && c.file) nodes.push({ ...box, type: 'file', file: await to.file(c) })
      else if (c.type === 'ink') nodes.push({ ...box, type: 'file', file: await to.ink(c) })
      else if (c.type === 'wall') nodes.push({ ...box, type: 'file', file: `${to.nameOf(c.to)}.canvas` })
      else if (c.type === 'zone') nodes.push({ ...box, type: 'group', label: c.text })
      else if (c.type === 'link') nodes.push({ ...box, type: 'link', url: c.url })
      else
        nodes.push({
          ...box,
          type: 'text',
          text:
            c.type === 'palette'
              ? c.colors.join('\n')
              : c.type === 'table'
                ? asMarkdown(c.text)
                : inMarkdown(wordsOf(c)),
          ...PAPERS[c.color],
        })
    }
    const edges = source.lines(id).map((l) => ({
      id: l.id,
      fromNode: l.a,
      toNode: l.b,
      ...(l.text && { label: l.text }),
      ...(HEX[l.color] && l.color && { color: HEX[l.color] }),
      ...(l.ends === 'both' && { fromEnd: 'arrow' }),
      ...(l.ends === 'none' && { toEnd: 'none' }),
      // Not in the format: another app passes over it.
      ...(l.style && { style: l.style }),
    }))
    to.write(`${to.nameOf(id)}.canvas`, JSON.stringify({ nodes, edges }, null, 2))
  }
  return zip(to.files)
}

/** The colours JSON Canvas has names for. */
const PAPERS: Record<string, { color?: string }> = {
  pink: { color: '1' },
  yellow: { color: '3' },
  green: { color: '4' },
  blue: { color: '5' },
}

export const fileName = (title: string) =>
  title
    .replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+/, '')
    .slice(0, 80)
    .trim() || 'Wall'

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
const crc = (bytes: Uint8Array) => {
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Files in a zip, as they are: pictures do not get smaller. */
export function zip(files: Map<string, Uint8Array>): Blob {
  const parts: BlobPart[] = []
  const index: BlobPart[] = []
  let at = 0
  let size = 0
  const record = (fields: [bytes: 2 | 4, value: number][]) => {
    const view = new DataView(new ArrayBuffer(fields.reduce((n, [b]) => n + b, 0)))
    let i = 0
    for (const [b, v] of fields) {
      if (b === 2) view.setUint16(i, v, true)
      else view.setUint32(i, v, true)
      i += b
    }
    return new Uint8Array(view.buffer)
  }
  for (const [name, bytes] of files) {
    const title = new TextEncoder().encode(name)
    // Version 2.0, names in UTF-8, stored, 1 January 2026.
    const about: [2 | 4, number][] = [
      [2, 20],
      [2, 0x800],
      [2, 0],
      [2, 0],
      [2, 0x5c21],
      [4, crc(bytes)],
      [4, bytes.length],
      [4, bytes.length],
      [2, title.length],
      [2, 0],
    ]
    const head = record([[4, 0x04034b50], ...about])
    parts.push(head, title, bytes as Uint8Array<ArrayBuffer>)
    const entry = record([[4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]])
    index.push(entry, title)
    size += entry.length + title.length
    at += head.length + title.length + bytes.length
  }
  const end = record([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, files.size],
    [2, files.size],
    [4, size],
    [4, at],
    [2, 0],
  ])
  return new Blob([...parts, ...index, end], { type: 'application/zip' })
}

export function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
