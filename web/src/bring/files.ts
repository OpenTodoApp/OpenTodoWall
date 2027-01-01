import { naturalWidth, tableIn } from '../board/table'
import { canvasWall, type FileOf } from './canvas'
import { isShort, pageWall, pageWords } from './markdown'
import { emptyPlan, newPlanned, type Piece, type Plan } from './plan'
import { unzip } from './unzip'
import { plain } from './words'

const KINDS: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
}
const extension = (path: string) => /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
const isPage = (path: string) => ['md', 'markdown', 'txt'].includes(extension(path))
const nameOf = (path: string) =>
  path
    .split('/')
    .at(-1)!
    .replace(/\.\w+$/, '')

/** What the app opens besides pictures. */
export const OPENS = '.canvas,.md,.markdown,.txt,.csv,.tsv,.zip'
export const isBoard = (f: File) => OPENS.split(',').includes(`.${extension(f.name)}`)

/** Dropped files as walls: canvases with the pictures and pages they show, pages, or a zip of any of them. */
export async function planOf(dropped: File[]): Promise<Plan> {
  const [one] = dropped
  const files = new Map<string, Blob>()
  for (const f of dropped)
    if (extension(f.name) === 'zip') for (const [path, blob] of await unzip(f)) files.set(path, blob)
    else files.set(f.name, f)
  const plan = emptyPlan('')
  const paths = [...files.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const texts = new Map<string, string>()
  for (const p of paths)
    if (isPage(p) || ['canvas', 'svg', 'csv', 'tsv'].includes(extension(p))) texts.set(p, await files.get(p)!.text())
  const used = new Set<string>()
  // Obsidian writes paths from the top of its vault, which may not be the top of what was dropped.
  const find = (path: string) =>
    files.has(path)
      ? path
      : (paths.find((p) => p.endsWith(`/${path}`)) ?? paths.find((p) => p.split('/').at(-1) === path.split('/').at(-1)))
  const picture = (path: string) => {
    const found = find(path)
    const kind = found && KINDS[extension(found)]
    if (!kind) return null
    used.add(found)
    plan.files.set(found, new Blob([files.get(found)!], { type: kind }))
    return found
  }
  const fileOf: FileOf = (path) => {
    const found = find(path)
    if (!found) return null
    used.add(found)
    if (extension(found) === 'canvas') return { wall: found }
    if (isPage(found)) return { words: plain(pageWords(texts.get(found)!)).slice(0, 60_000) }
    const kept = picture(path)
    if (!kept) {
      plan.files.set(found, files.get(found)!)
      return { file: found }
    }
    if (extension(found) === 'svg') return { ink: texts.get(found)! }
    return { picture: kept }
  }
  for (const p of paths) if (extension(p) === 'canvas') plan.walls.set(p, canvasWall(texts.get(p)!, nameOf(p), fileOf))
  // A drawing taken in as one needs no picture; a picture in SVG is known by the path the canvas used.
  for (const w of plan.walls.values())
    for (const c of w.pieces)
      if (c.type === 'image' && c.picture && !plan.files.has(c.picture)) c.picture = picture(c.picture) ?? c.picture

  const loose: Piece[] = []
  for (const p of paths) {
    if (used.has(p)) continue
    if (plan.walls.has(p)) loose.push({ key: p, type: 'wall', to: p, w: 380, h: 270 })
    else if (isPage(p) && isShort(texts.get(p)!))
      loose.push({ key: p, type: 'note', text: plain(pageWords(texts.get(p)!)) || nameOf(p), w: 300 })
    else if (isPage(p)) {
      plan.walls.set(p, pageWall(texts.get(p)!, nameOf(p), picture))
      loose.push({ key: p, type: 'wall', to: p, w: 380, h: 270 })
    }
  }
  // After the pages, which use some
  for (const p of paths)
    if (!used.has(p) && !plan.walls.has(p) && !isPage(p)) {
      const rows = ['csv', 'tsv'].includes(extension(p)) && tableIn(texts.get(p)!)
      if (rows) loose.push({ key: p, type: 'table', text: rows, w: naturalWidth(rows) })
      else if (picture(p)) loose.push({ key: p, type: 'image', picture: p, text: nameOf(p), w: 300 })
      else {
        plan.files.set(p, files.get(p)!)
        loose.push({ key: p, type: 'file', file: p, text: p.split('/').at(-1)!, w: 300 })
      }
    }
  if (loose.length === 1 && loose[0]!.type === 'wall') plan.first = loose[0]!.to!
  else if (!loose.length && plan.walls.size) plan.first = plan.walls.keys().next().value!
  else {
    // Several things side by side, on a wall of their own
    const across = Math.max(2, Math.ceil(Math.sqrt(loose.length)))
    const all = newPlanned(nameOf(one?.name ?? ''))
    all.pieces = loose.map((c, i) => ({
      ...c,
      x: (i % across) * 404,
      y: Math.floor(i / across) * 30,
      h: c.type === 'wall' ? c.h : 0,
    }))
    plan.walls = new Map([['', all], ...plan.walls])
  }
  return plan
}
