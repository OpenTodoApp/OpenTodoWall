import { naturalWidth, rowsOf, textOf } from '../board/table'
import { emptyPlan, isWeb, newPlanned, paperOf, type Piece, type Plan } from './plan'
import { inflated } from './unzip'
import { bare, marked } from '../board/inline'

/** What the browser extension read of a Milanote board (extension/milanote.js). Milanote has no published format: this is
 * what its own page works with, so every field may be missing or of another shape. */
interface Said {
  board: string
  elements: Record<string, Element>
  comments?: unknown
}
type Fields = Record<string, unknown>
interface Element {
  id: string
  elementType: string
  location: Fields
  content: Fields
}

/** Milanote counts in squares of its grid. */
const GRID = 10
const NAMES: Record<string, string> = {
  GREY: '#bbbec3',
  CYAN: '#62dbc8',
  GREEN: '#7cd651',
  BROWN: '#d58558',
  YELLOW: '#ffd14d',
  ORANGE: '#ff8d48',
  RED: '#ff5757',
  PINK: '#ff6ed4',
  PURPLE: '#ad6fff',
  BLUE: '#4ebafd',
  DEEP_BLUE: '#5882f8',
  WHITE: '#ffffff',
  CHARCOAL: '#5f6672',
}

const fields = (v: unknown): Fields => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Fields) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const number = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or)
const string = (v: unknown) => (typeof v === 'string' ? v : '')

const MOST = 40 << 20

/** The board in an address the extension opened: /add#milanote=… */
export async function boardIn(hash: string): Promise<Plan | null> {
  const packed = /^#milanote=([\w-]+)$/.exec(hash)?.[1]
  if (!packed) return null
  const bytes = Uint8Array.from(atob(packed.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
  return milanotePlan(JSON.parse(new TextDecoder().decode(await inflated(new Blob([bytes]), MOST))))
}

export function milanotePlan(said: unknown): Plan {
  const { board, elements, comments } = fields(said) as unknown as Said
  const plan = emptyPlan(string(board))
  const all = new Map<string, Element>()
  const under = new Map<string, Element[]>()
  for (const [id, e] of Object.entries(fields(elements))) {
    const { elementType, location, content } = fields(e)
    const made = { id, elementType: string(elementType), location: fields(location), content: fields(content) }
    if (made.location.section === 'TRASH') continue
    all.set(id, made)
    const parent = string(made.location.parentId)
    under.set(parent, [...(under.get(parent) ?? []), made])
  }
  if (!all.has(plan.first)) throw new Error('no board')
  const place = (e: Element) => fields(e.location.position)
  const inOrder = (id: string) =>
    [...(under.get(id) ?? [])].sort((a, b) => {
      const [p, q] = [place(a), place(b)]
      return number(p.index) - number(q.index) || number(p.score) - number(q.score) || number(p.y) - number(q.y)
    })

  const piecesOf = (e: Element, column?: string): Piece | null => {
    const c = e.content
    const p = place(e)
    const at = {
      key: e.id,
      column,
      x: Math.round(number(p.x) * GRID),
      y: Math.round(number(p.y) * GRID),
      w: Math.round(Math.min(200, Math.max(6, number(c.width, 30))) * GRID),
    }
    const title = titleOf(c.title)
    const text = wordsOf(c.textContent)
    const caption = wordsOf(c.caption) || text
    const note = (words: string, color = ''): Piece | null =>
      words.trim() ? { ...at, type: 'note', text: words.trim().slice(0, 60_000), color } : null
    const paper = paperIn(c.background) || paperIn(c.color)
    const picture = pictureIn(c)
    const image = fields(c.image)
    const shaped = (url = ''): Piece => {
      const [w, h] = [number(image.width), number(image.height)]
      return {
        ...at,
        type: 'image',
        picture,
        url,
        h: w && h ? Math.round((at.w * h) / w) : 0,
        text: title.slice(0, 2000),
        caption: caption.slice(0, 2000),
      }
    }
    switch (e.elementType) {
      case 'BOARD':
        return { ...at, type: 'wall', to: e.id, text: title, w: 220, h: 150 }
      case 'COLUMN':
        return { ...at, type: 'zone', text: title.replaceAll('\n', ' ') }
      case 'CARD':
      case 'DOCUMENT':
        return note([title && `# ${title}`, text].filter(Boolean).join('\n'), paper)
      case 'TASK_LIST': {
        const tasks = inOrder(e.id).filter((o) => o.elementType === 'TASK')
        return note([title && `# ${title}`, ...tasks.map(taskLine)].filter(Boolean).join('\n'), paper)
      }
      case 'TASK':
        return note(taskLine(e), paper)
      case 'LINK': {
        const link = fields(c.link)
        const url = [link.url, c.url].find(isWeb)
        if (!url) return note(title || caption)
        if (picture) return { ...shaped(url), caption: title || string(link.title) || caption }
        return { ...at, type: 'link', url, text: (title || string(link.title) || new URL(url).hostname).slice(0, 500) }
      }
      case 'IMAGE':
        return picture ? shaped() : note(caption || title)
      case 'SKETCH':
      case 'ANNOTATION': {
        const drawing = fields(c.drawing)
        const svg = string(drawing.svg)
        if (!svg.trimStart().startsWith('<svg')) return null
        const [w, h] = [number(drawing.width, 300), number(drawing.height, 200)]
        plan.files.set(e.id, new Blob([withNamespace(svg)], { type: 'image/svg+xml' }))
        const wide = c.width ? at.w : Math.round(w)
        return { ...at, type: 'image', picture: e.id, w: wide, h: Math.round((wide * h) / w) || 200 }
      }
      case 'COLOR_SWATCH': {
        const color = hexOf(c.color) || hexOf(c.background)
        return color ? { ...at, type: 'palette', colors: [color], h: 120, w: Math.min(at.w, 200) } : null
      }
      case 'FILE': {
        const file = fields(c.file)
        const name = title || string(file.filename)
        if (isWeb(file.url)) return { ...at, type: 'file', file: file.url, picture, text: name }
        return picture ? { ...shaped(), text: name } : note(name)
      }
      case 'TABLE': {
        const rows = list(fields(c.tableContent).data).map((r) => list(r).map(cellOf))
        if (title) rows.unshift([title])
        const table = rows.length ? textOf(rowsOf(rows.map((r) => r.join('\t')).join('\n'))) : ''
        return table
          ? { ...at, type: 'table', text: table, w: Math.max(at.w, Math.min(600, naturalWidth(table))) }
          : null
      }
      case 'ALIAS': {
        const to = all.get(string(c.linkTo))
        return note(`→ ${title || titleOf(to?.content.title) || ''}`)
      }
      case 'COMMENT_THREAD':
        return note(saidIn(comments, string(c.threadId) || e.id).join('\n\n'), 'yellow')
      default:
        return note([title && `# ${title}`, text].filter(Boolean).join('\n'))
    }
  }

  const waiting = [plan.first]
  for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
    if (plan.walls.has(id)) continue
    const wall = newPlanned(titleOf(all.get(id)?.content.title) || 'Milanote')
    plan.walls.set(id, wall)
    const lines: Element[] = []
    const take = (e: Element, column?: string) => {
      if (e.elementType === 'LINE') return void lines.push(e)
      const piece = piecesOf(e, column)
      if (!piece) return void (e.elementType === 'SKELETON' || plan.left++)
      wall.pieces.push(piece)
      if (e.elementType === 'BOARD') waiting.push(e.id)
      if (e.elementType === 'COLUMN') for (const o of inOrder(e.id)) take(o, e.id)
    }
    const here = inOrder(id)
    const unsorted = here.filter((e) => e.location.section === 'INBOX')
    for (const e of here) if (!unsorted.includes(e)) take(e)
    boardsApart(wall.pieces)
    if (unsorted.length) {
      const right = Math.max(0, ...wall.pieces.map((p) => p.x! + p.w!))
      const top = Math.min(...wall.pieces.map((p) => p.y!).concat(wall.pieces.length ? [] : [0]))
      const column = `${id} unsorted`
      wall.pieces.push({ key: column, type: 'zone', text: 'Unsorted', x: right + 60, y: top, w: 332 })
      for (const e of unsorted) take(e, column)
    }
    for (const e of lines) {
      const [start, end] = [fields(e.content.start), fields(e.content.end)]
      const [a, b] = [string(start.elementId), string(end.elementId)]
      if (a && b) wall.lines.push({ a, b, text: titleOf(e.content.lineLabel) || titleOf(e.content.title) })
      else {
        const loose = lineAlone(e, start, end, wall.pieces)
        if (loose) wall.pieces.push(loose)
        else plan.left++
      }
    }
  }
  return plan
}

/** Milanote shows a board as a small icon, Wall as a card one looks into: as large as the space beside it allows. */
function boardsApart(pieces: Piece[]) {
  for (const b of pieces) {
    if (b.type !== 'wall' || b.column) continue
    const beside = pieces
      .filter((p) => p !== b && !p.column && p.x! > b.x! && Math.abs(p.y! - b.y!) < 140)
      .map((p) => p.x! - b.x! - 14)
    b.w = Math.max(110, Math.min(b.w!, ...beside))
    b.h = Math.round(b.w * 0.7)
  }
}

/** A line that joins no two cards is drawn. */
function lineAlone(e: Element, start: Fields, end: Fields, pieces: Piece[]): Piece | null {
  const p = fields(e.location.position)
  const point = (o: Fields) => {
    const card = pieces.find((c) => c.key === o.elementId)
    if (card) return { x: card.x! + card.w! / 2, y: card.y! + (card.h || 80) / 2 }
    return { x: (number(p.x) + number(o.x)) * GRID, y: (number(p.y) + number(o.y)) * GRID }
  }
  const [a, b] = [point(start), point(end)]
  const [x, y] = [Math.min(a.x, b.x) - 4, Math.min(a.y, b.y) - 4]
  const [w, h] = [Math.round(Math.abs(a.x - b.x) + 8), Math.round(Math.abs(a.y - b.y) + 8)]
  if (w + h < 40) return null
  const at = (q: { x: number; y: number }) => `${Math.round(q.x - x)} ${Math.round(q.y - y)}`
  return {
    key: e.id,
    type: 'ink',
    x: Math.round(x),
    y: Math.round(y),
    w,
    h,
    size: `${w} ${h}`,
    path: `M${at(a)}L${at(b)}`,
  }
}

function taskLine(e: Element): string {
  const c = e.content
  const done = c.isComplete === true || c.checked === true || c.completed === true
  const words = (wordsOf(c.textContent) || wordsOf(c.title)).replaceAll('\n', ' ')
  const due = dayOf(c.dueDate)
  return `[${done ? 'x' : ' '}] ${words}${due ? ` (${due})` : ''}`
}

function dayOf(v: unknown): string {
  const day = typeof v === 'number' || typeof v === 'string' ? new Date(v) : null
  return day && day.getTime() > 0 ? day.toISOString().slice(0, 10) : ''
}

function cellOf(cell: unknown): string {
  const value = cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell
  return typeof value === 'number' ? String(value) : titleOf(value).replace(/\s+/g, ' ')
}

/** The comments of a thread, in whichever way they are grouped. */
function saidIn(comments: unknown, thread: string): string[] {
  const found: { at: number; text: string }[] = []
  const look = (v: unknown, inside: boolean, depth: number) => {
    if (depth > 5 || !v || typeof v !== 'object') return
    const o = v as Fields
    const mine = inside || o.threadId === thread
    const text = mine && !Array.isArray(v) ? wordsOf(o.textContent ?? o.text ?? o.content) : ''
    if (text) return void found.push({ at: number(o.timestamp ?? o.createdAt), text })
    for (const [k, x] of Object.entries(o)) look(x, mine || k === thread, depth + 1)
  }
  look(comments, false, 0)
  return found.sort((a, b) => a.at - b.at).map((f) => f.text)
}

function pictureIn(c: Fields): string | undefined {
  for (const from of [fields(c.image), fields(c.originalImage)])
    for (const size of ['original', 'huge', 'large', 'regular', 'thumb', 'url']) {
      const v = from[size]
      const url = typeof v === 'string' ? v : fields(v).url
      if (isWeb(url)) return url
    }
}

const withNamespace = (svg: string) =>
  /^\s*<svg[^>]*\sxmlns=/.test(svg) ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')

function hexOf(v: unknown): string {
  if (typeof v === 'string') return NAMES[v] ?? (/^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7).toLowerCase() : '')
  const c = fields(v)
  if (typeof c.value === 'string') return hexOf(c.value)
  const hex = (r: number, g: number, b: number) =>
    `#${[r, g, b]
      .map((n) =>
        Math.max(0, Math.min(255, Math.round(n)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`
  if (typeof c.r === 'number') return hex(c.r, number(c.g), number(c.b))
  if (typeof c.h !== 'number') return typeof c.name === 'string' ? hexOf(c.name) : ''
  const part = (n: unknown) => (number(n) > 1 ? number(n) / 100 : number(n))
  const [s, l] = [part(c.s), part(c.l)]
  const at = (n: number) => {
    const k = (n + number(c.h) / 30) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return hex(at(0), at(8), at(4))
}
const paperIn = (v: unknown) => {
  const hex = hexOf(v)
  return hex && paperOf(hex)
}

// Words

/** Milanote's text, of the editor it has now or of the one before it, as a note is written. */
export function wordsOf(v: unknown): string {
  if (typeof v === 'string') {
    if (!/^\s*\{/.test(v)) return v.trim()
    try {
      return wordsOf(JSON.parse(v))
    } catch {
      return v.trim()
    }
  }
  const o = fields(v)
  const lines = Array.isArray(o.blocks) ? blocks(o) : nodes(o)
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The same without marks, for a name. */
const titleOf = (v: unknown) => bare(wordsOf(v))

const HEADS = /^(heading|header-|title)/i

function blocks(o: Fields): string[] {
  const links = fields(o.entityMap)
  return list(o.blocks).map((b) => {
    const { text, type, data, entityRanges, inlineStyleRanges } = fields(b)
    const words = string(text)
    // Where the look of the words changes, and how they look from there.
    const looks = [...list(inlineStyleRanges), ...list(entityRanges)].map(fields).map((r) => ({
      from: number(r.offset),
      to: number(r.offset) + number(r.length),
      style: string(r.style),
      url: r.style ? undefined : fields(fields(links[String(r.key)]).data).url,
    }))
    const edges = [...new Set([0, words.length, ...looks.flatMap((l) => [l.from, l.to])])].sort((x, y) => x - y)
    const all = edges.slice(1).map((to, i) => {
      const on = looks.filter((l) => l.from <= edges[i]! && l.to >= to)
      const is = (style: string) => on.some((l) => l.style === style)
      const url = on.find((l) => isWeb(l.url))?.url as string | undefined
      const style = { bold: is('BOLD'), italic: is('ITALIC'), strike: is('STRIKETHROUGH'), ...(url ? { url } : {}) }
      return marked(words.slice(edges[i], to), style)
    })
    const kind = string(type)
    if (/check/i.test(kind)) return `[${fields(data).checked === true ? 'x' : ' '}] ${all.join('')}`
    return (HEADS.test(kind) ? '# ' : kind.includes('list-item') ? '- ' : '') + all.join('')
  })
}

function nodes(node: Fields, mark = ''): string[] {
  const type = string(node.type)
  const inner = list(node.content).map(fields)
  if (!inner.length)
    return type === 'paragraph' || HEADS.test(type) ? [mark] : type === 'text' ? [string(node.text)] : []
  if (inner.some((n) => n.type === 'text' || n.type === 'hardBreak' || n.type === 'mention')) {
    const words = inner.map(run).join('')
    return [(HEADS.test(type) && !mark ? '# ' : mark) + words]
  }
  const attrs = fields(node.attrs)
  const box = /(check|task).*item/i.test(type)
  const own = box ? `[${attrs.checked === true ? 'x' : ' '}] ` : /listitem|list_item/i.test(type) ? '- ' : mark
  // Only the first line of an item has its mark.
  return inner.flatMap((n, i) => nodes(n, i === 0 || own === mark ? own : ''))
}

function run(n: Fields): string {
  if (n.type === 'hardBreak') return '\n'
  if (n.type === 'mention') return `@${string(fields(n.attrs).label)}`
  const marks = list(n.marks).map(fields)
  const is = (name: RegExp) => marks.some((m) => name.test(string(m.type)))
  const url = fields(marks.find((m) => m.type === 'link')?.attrs).href
  return marked(string(n.text), {
    bold: is(/^(bold|strong)$/),
    italic: is(/^(italic|em)$/),
    strike: is(/^strike/),
    ...(isWeb(url) ? { url } : {}),
  })
}
