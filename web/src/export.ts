import { HEX, MARKER, widthOfInk } from './board/ink'
import { rectOf, wordsOf } from './board/geometry'
import { asMarkdown } from './board/table'
import { SMALL } from './board/text'
import { contentOf, paintAll, type Colours, type Source } from './board/paint'
import { about } from './data/files'
import type { Pictures } from './data/pictures'

/** The biggest side browsers draw without trouble; Safari on a phone draws no more than 16 million pixels at once. */
const SIDE = 8000
const PIXELS = 16_000_000

/** A whole wall as one picture. */
export async function asPicture(wall: string, source: Source, pictures: Pictures, colours: Colours): Promise<Blob> {
  const all = contentOf(source.cards(wall))
  const pad = 48
  const [w, h] = [all.w + 2 * pad, all.h + 2 * pad]
  const scale = Math.min(2, SIDE / Math.max(w, h), Math.sqrt(PIXELS / (w * h)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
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

/** A wall and the walls in it, as JSON Canvas files (jsoncanvas.org) with their pictures, as Obsidian and others open. */
export async function asCanvas(wall: string, source: Source, pictures: Pictures): Promise<Blob> {
  const files = new Map<string, Uint8Array>()
  const names = new Map<string, string>()
  const taken = new Set<string>()
  const nameOf = (id: string) => {
    let name = names.get(id)
    if (!name) {
      const base = fileName(source.title(id))
      name = base
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`
      taken.add(name.toLowerCase())
      names.set(id, name)
    }
    return `${name}.canvas`
  }
  const waiting = [wall]
  const done = new Set<string>()
  for (let id = waiting.shift(); id; id = waiting.shift()) {
    if (done.has(id)) continue
    done.add(id)
    const nodes: object[] = []
    for (const c of source.cards(id)) {
      const r = rectOf(c)
      const box = { id: c.id, x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) }
      if (c.type === 'image') {
        const blob = await pictures.blob(c.picture, true)
        const file = `pictures/${c.picture.slice(0, 16)}.${blob.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'}`
        if (!files.has(file)) files.set(file, new Uint8Array(await blob.arrayBuffer()))
        nodes.push({ ...box, type: 'file', file })
      } else if (c.type === 'file' && c.file) {
        const file = `files/${c.file.slice(0, 8)} ${about(c).name.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')}`
        if (!files.has(file)) files.set(file, new Uint8Array(await (await pictures.fileBlob(c.file)).arrayBuffer()))
        nodes.push({ ...box, type: 'file', file })
      } else if (c.type === 'wall') {
        waiting.push(c.to)
        nodes.push({ ...box, type: 'file', file: nameOf(c.to) })
      } else if (c.type === 'zone') nodes.push({ ...box, type: 'group', label: c.text })
      else if (c.type === 'link') nodes.push({ ...box, type: 'link', url: c.url })
      else if (c.type === 'ink') {
        const file = `pictures/${c.id}.svg`
        const [w, h] = c.size.split(' ')
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><path d="${c.path.replace(/[^MLQ\d. -]/g, '')}" fill="none" stroke="${HEX[c.color] ?? HEX['']}" stroke-width="${widthOfInk(c)}" stroke-linecap="round" stroke-linejoin="round"${c.stroke === 'marker' ? ` opacity="${MARKER}"` : ''}/></svg>`
        files.set(file, new TextEncoder().encode(svg))
        nodes.push({ ...box, type: 'file', file })
      } else
        nodes.push({
          ...box,
          type: 'text',
          text:
            c.type === 'palette'
              ? c.colors.join('\n')
              : c.type === 'table'
                ? asMarkdown(c.text)
                : wordsOf(c)
                    .replaceAll(SMALL, '')
                    .replace(/^\[( |x)\] /gim, '- [$1] '),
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
    files.set(nameOf(id), new TextEncoder().encode(JSON.stringify({ nodes, edges }, null, 2)))
  }
  return zip(files)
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
