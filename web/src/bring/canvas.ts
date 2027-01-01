import { HEX, INKS, STROKES } from '../board/ink'
import { pastedTable } from '../board/table'
import { newPlanned, isWeb, paperOf, type Piece, type PlannedWall } from './plan'
import { plain } from './words'

const PRESETS: Record<string, string> = { 1: 'pink', 2: 'yellow', 3: 'yellow', 4: 'green', 5: 'blue', 6: 'pink' }
const text = (v: unknown) => (typeof v === 'string' ? v : '')
const number = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : or)
const lastOf = (path: string) => path.split('/').at(-1)!

/** What a file on the canvas is, among the ones that came along. */
export type FileOf = (
  path: string,
) => { wall: string } | { picture: string } | { words: string } | { ink: string } | { file: string } | null

/** The colour of a line: the six of the format, and those that Wall writes. */
const LINES: Record<string, string> = { 1: 'red', 2: 'orange', 3: 'orange', 4: 'green', 5: 'blue', 6: 'purple' }
const inkOf = (color: string) => LINES[color] ?? INKS.find((name) => name && HEX[name] === color) ?? ''

/** A JSON Canvas (jsoncanvas.org), as Obsidian writes and as Wall exports. */
export function canvasWall(json: string, title: string, fileOf: FileOf): PlannedWall {
  const said = JSON.parse(json) as { nodes?: unknown; edges?: unknown }
  const list = (v: unknown) =>
    Array.isArray(v) ? (v as Record<string, unknown>[]).filter((o) => o && typeof o === 'object') : []
  const wall = newPlanned(title)
  for (const n of list(said.nodes)) {
    const at = {
      key: text(n.id),
      x: number(n.x),
      y: number(n.y),
      w: Math.max(60, number(n.width, 260)),
      h: Math.max(20, number(n.height, 60)),
    }
    const color = text(n.color)
    const paper = color ? (PRESETS[color] ?? (/^#[0-9a-f]{6}$/i.test(color) ? paperOf(color) : '')) : ''
    wall.pieces.push({ ...at, ...pieceOf(n, paper, fileOf) })
  }
  for (const e of list(said.edges)) {
    const [from, to] = [e.fromEnd === 'arrow', e.toEnd !== 'none']
    // An arrow only at the beginning is a line that goes the other way.
    const [a, b] = from && !to ? [e.toNode, e.fromNode] : [e.fromNode, e.toNode]
    wall.lines.push({
      a: text(a),
      b: text(b),
      text: text(e.label),
      color: inkOf(text(e.color)),
      style: e.style === 'dashed' ? 'dashed' : '',
      ends: from === to ? (from ? 'both' : 'none') : '',
    })
  }
  return wall
}

function pieceOf(n: Record<string, unknown>, color: string, fileOf: FileOf): Partial<Piece> {
  if (n.type === 'group') return { type: 'zone', text: text(n.label) }
  if (n.type === 'link' && isWeb(n.url))
    return { type: 'link', url: n.url, text: new URL(n.url).hostname.replace(/^www\./, '') }
  if (n.type !== 'file') {
    const words = text(n.text) || text(n.url)
    const colors = words.toLowerCase().split('\n')
    const table = pastedTable(words)
    if (table && words.includes('|')) return { type: 'table', text: table }
    return colors.every((c) => /^#[0-9a-f]{6}$/.test(c))
      ? { type: 'palette', colors }
      : { type: 'note', color, text: plain(words) }
  }
  const path = text(n.file)
  const name = lastOf(path).replace(/\.\w+$/, '')
  const file = fileOf(path)
  if (!file) return { type: 'note', color, text: name }
  if ('wall' in file) return { type: 'wall', to: file.wall, text: name }
  if ('words' in file) return { type: 'note', color, text: file.words }
  // Wall writes a file's hash before its name (export.ts).
  if ('file' in file) return { type: 'file', file: file.file, text: lastOf(path).replace(/^[0-9a-f]{8} /, '') }
  if ('ink' in file) {
    // A drawing Wall wrote (export.ts)
    const [, size, line, hex, wide] =
      /^<svg [^>]*viewBox="0 0 ([\d.]+ [\d.]+)"><path d="([MLQ\d. -]+)" fill="none"(?: stroke="(#\w{6})" stroke-width="(\d+)")?[^>]*\/><\/svg>$/.exec(
        file.ink,
      ) ?? []
    if (size && line) {
      const color = INKS.find((name) => HEX[name] === hex) ?? ''
      const stroke = Object.entries(STROKES).find(([, w]) => w === Number(wide))?.[0] ?? ''
      return { type: 'ink', path: line, size, color, stroke }
    }
    return { type: 'image', picture: path }
  }
  // Wall names pictures after their content, which says nothing to a person.
  return { type: 'image', picture: file.picture, text: /^[0-9a-f]{16}$/.test(name) ? '' : name }
}
