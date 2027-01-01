import type { Card, Line } from '../data/model'
import type { Pictures } from '../data/pictures'
import { paintBadge, type Badge } from '../ui/badge'
import { isDark } from './colour'
import { about, aboutLine } from '../data/files'
import {
  CAPTION_PAD,
  captionHeight,
  captionLines,
  bounds,
  curve,
  HEAD,
  headed,
  lens,
  LINK_TOP,
  PAD,
  rectOf,
  shownOf,
  wordsOf,
  type Point,
  type Rect,
} from './geometry'
import { INKS, MARKER, widthOfInk } from './ink'
import { cropOf } from './crop'
import { boldOf, linesOf, looksOf, type TextLine } from './text'
import { CELL, CELL_LOOKS, layOut } from './table'

export interface Colours {
  canvas: string
  dot: string
  surface: string
  zone: string
  text: string
  muted: string
  line: string
  accent: string
  onAccent: string
  paper: Record<string, string>
  /** The colours of a pen, by name. */
  ink: Record<string, string>
}

export function coloursOf(el: Element): Colours {
  const style = getComputedStyle(el)
  const c = (name: string) => style.getPropertyValue(`--color-${name}`).trim()
  return {
    canvas: c('wall'),
    dot: c('dot'),
    surface: c('surface'),
    zone: c('zone'),
    text: c('default'),
    muted: c('muted'),
    line: c('line'),
    accent: c('accent-text'),
    onAccent: c('surface'),
    ink: Object.fromEntries(INKS.slice(1).map((name) => [name, c(`ink-${name}`)])),
    paper: { yellow: c('paper-yellow'), blue: c('paper-blue'), green: c('paper-green'), pink: c('paper-pink') },
  }
}

/** What there is to paint: the walls as they are, or as they were. */
export interface Source {
  title(wall: string): string
  badge(wall: string): Badge
  cards(wall: string): Card[]
  lines(wall: string): Line[]
}

export interface Brush {
  g: CanvasRenderingContext2D
  /** How many pixels of the canvas a unit of the wall is: words too small to read become bars. */
  scale: number
  colours: Colours
  pictures: Pick<Pictures, 'bitmap'>
  source: Source
}

const FONT = "'OpenTodo Inter', system-ui, sans-serif"

export function paintZone({ g, colours }: Brush, c: Card, r: Rect, title = true) {
  box(g, r, 18)
  g.fillStyle = colours.zone
  g.fill()
  g.lineWidth = 1
  g.strokeStyle = colours.line
  g.stroke()
  if (!title) return
  g.save()
  box(g, r, 18)
  g.clip()
  g.fillStyle = colours.text
  g.font = `680 25px ${FONT}`
  g.textBaseline = 'middle'
  g.fillText(c.text, r.x + 22, r.y + 33)
  g.restore()
}

export function paintLine(
  { g, colours }: Brush,
  l: Pick<Line, 'text' | 'color' | 'style' | 'ends'>,
  a: Rect,
  b: Rect,
  on = false,
) {
  const c = curve(a, b)
  const [cos, sin] = [Math.cos(c.turn), Math.sin(c.turn)]
  // An arrow takes the place of the end of the line.
  const back = (p: Point, k: number) => ({ x: p.x - cos * 8 * k, y: p.y - sin * 8 * k })
  const from = l.ends === 'both' ? back(c.from, -1) : c.from
  const to = l.ends === 'none' ? c.to : back(c.to, 1)
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(from.x, from.y)
  g.bezierCurveTo(c.c1.x, c.c1.y, c.c2.x, c.c2.y, to.x, to.y)
  if (on) {
    // Selected, it keeps its colour and shines.
    g.strokeStyle = colours.accent
    g.lineWidth = 9
    g.globalAlpha *= 0.3
    g.stroke()
    g.globalAlpha /= 0.3
  }
  g.strokeStyle = g.fillStyle = colours.ink[l.color] ?? (on ? colours.accent : colours.muted)
  g.lineWidth = on ? 3 : 2.2
  if (l.style === 'dashed') g.setLineDash([7, 7])
  g.stroke()
  g.setLineDash([])
  const arrow = (p: Point, k: number) => {
    g.beginPath()
    g.moveTo(p.x, p.y)
    g.lineTo(p.x - k * (cos * 10 - sin * 6), p.y - k * (sin * 10 + cos * 6))
    g.lineTo(p.x - k * (cos * 10 + sin * 6), p.y - k * (sin * 10 - cos * 6))
    g.fill()
  }
  if (l.ends !== 'none') arrow(c.to, 1)
  if (l.ends === 'both') arrow(c.from, -1)
  if (!l.text) return
  g.font = `500 13px ${FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.lineWidth = 6
  g.strokeStyle = colours.canvas
  g.strokeText(l.text, c.mid.x, c.mid.y)
  g.fillStyle = colours.text
  g.fillText(l.text, c.mid.x, c.mid.y)
  g.textAlign = 'start'
}

/** Cards narrower than this, in pixels of the canvas, are a spot of their colour: nobody sees more of them. */
const SPECK = 18
function paintSpeck({ g, colours, pictures, scale }: Brush, c: Card, r: Rect) {
  const map = c.picture && pictures.bitmap(c.picture, c.w * scale)
  if (map) return g.drawImage(map, r.x, r.y, r.w, r.h)
  g.fillStyle = c.size === 'big' ? colours.muted : (c.colors[0] ?? colours.paper[c.color] ?? colours.surface)
  if (c.size !== 'big') g.fillRect(r.x, r.y, r.w, r.h)
  if (c.picture || c.colors.length) return
  // The words as one grey, as the eye sees them.
  g.fillStyle = colours.line
  g.fillRect(r.x + r.w * 0.06, r.y + r.h * 0.2, r.w * 0.7, r.h * 0.5)
}

export function paintCard(brush: Brush, c: Card, r: Rect, depth = 0) {
  const { g, colours, pictures, scale } = brush
  if (c.type === 'zone') return paintZone(brush, c, r)
  if (c.type === 'ink') return paintInk(brush, c, r)
  if (r.w * scale < SPECK) return paintSpeck(brush, c, r)
  const bare = c.size === 'big'
  if (!bare) {
    box(g, r, 10)
    g.fillStyle =
      c.type === 'image'
        ? (c.colors[0] ?? colours.line)
        : c.type === 'wall'
          ? colours.canvas
          : (colours.paper[c.color] ?? colours.surface)
    g.fill()
  }
  if (c.picture && (c.type === 'image' || c.type === 'file')) {
    const part = cropOf(c)
    const map = pictures.bitmap(c.picture, (c.w / part.w) * scale)
    const under = captionHeight(c)
    if (under) {
      box(g, r, 10)
      g.fillStyle = colours.surface
      g.fill()
      paintRuns(brush, captionLines(c), 'caption', r.x + CAPTION_PAD.x, r.y + r.h - under + CAPTION_PAD.y)
    }
    if (!map) return
    g.save()
    if (scale > 0.15) {
      box(g, r, 10)
      g.clip()
    }
    // As object-fit: cover does, with the part of it that shows.
    const tall = r.h - under
    const [W, H] = [map.width * part.w, map.height * part.h]
    const k = Math.max(r.w / W, tall / H)
    const [w, h] = [r.w / k, tall / k]
    g.drawImage(map, map.width * part.x + (W - w) / 2, map.height * part.y + (H - h) / 2, w, h, r.x, r.y, r.w, tall)
    g.restore()
    if (c.type === 'file' && about(c).film) paintPlay(g, r)
    else if (c.type === 'file' && scale > 0.3) paintKind(brush, aboutLine(c), r)
    return
  }
  if (c.type === 'palette') return paintPalette(brush, c, r)
  if (!bare) {
    g.lineWidth = 1
    g.strokeStyle = colours.line
    g.stroke()
  }
  if (c.type === 'wall') return paintDoor(brush, c, r, depth)
  if (c.type === 'table') return paintTable(brush, c, r)
  const head = headed(c)
  const shown = shownOf(c)
  if (shown) paintShown(brush, c, { ...r, h: shown }, r)
  if (head !== null) paintWords(brush, head, r.x + PAD.x, r.y + shown + 20, 13, colours.muted)
  paintText(brush, c, r)
}

/** The picture of a link's page, over its name. */
function paintShown({ g, pictures, scale, colours }: Brush, c: Card, to: Rect, card: Rect) {
  g.save()
  box(g, card, 10)
  g.clip()
  g.fillStyle = c.colors[0] ?? colours.line
  g.fillRect(to.x, to.y, to.w, to.h)
  const map = pictures.bitmap(c.picture, c.w * scale)
  if (map) {
    const k = Math.max(to.w / map.width, to.h / map.height)
    const [w, h] = [to.w / k, to.h / k]
    g.drawImage(map, (map.width - w) / 2, (map.height - h) / 2, w, h, to.x, to.y, to.w, to.h)
  }
  g.restore()
}

function paintTable({ g, scale, colours }: Brush, c: Card, r: Rect) {
  const { columns, rows } = layOut(c.text, c.w)
  g.textBaseline = 'middle'
  rows.forEach((row, n) => {
    const look = CELL_LOOKS[n ? 1 : 0]
    g.fillStyle = colours.line
    if (n) g.fillRect(r.x, r.y + row.y, r.w, 1)
    g.font = look.font
    row.cells.forEach((lines, i) => {
      const column = columns[i]!
      if (i && scale > 0.15) {
        g.fillStyle = colours.line
        g.fillRect(r.x + column.x, r.y + row.y, 1, row.h)
      }
      lines.forEach((line, k) => {
        if (!line) return
        const y = r.y + row.y + CELL.y + (k + 0.5) * look.height
        const x = r.x + column.x + CELL.x
        if (look.size * scale < 4) {
          g.fillStyle = colours.muted
          g.globalAlpha *= 0.45
          g.fillRect(x, y - 3, Math.min(column.w - 2 * CELL.x, line.length * 7.5), 6)
          g.globalAlpha /= 0.45
          return
        }
        g.fillStyle = colours.text
        g.textAlign = column.number && n ? 'end' : 'start'
        g.fillText(line, column.number && n ? x + column.w - 2 * CELL.x : x, y + 0.5)
      })
    })
  })
  g.textAlign = 'start'
}

/** On the picture of any other file. */
function paintKind({ g }: Brush, text: string, r: Rect) {
  g.font = `600 12px ${FONT}`
  g.textBaseline = 'middle'
  g.fillStyle = 'rgb(0 0 0 / 0.55)'
  box(g, { x: r.x + 8, y: r.y + r.h - 32, w: g.measureText(text).width + 16, h: 24 }, 7)
  g.fill()
  g.fillStyle = '#fff'
  g.fillText(text, r.x + 16, r.y + r.h - 19.5)
}

/** On the picture of a film. */
function paintPlay(g: CanvasRenderingContext2D, r: Rect) {
  const [x, y] = [r.x + r.w / 2, r.y + r.h / 2]
  g.fillStyle = 'rgb(0 0 0 / 0.55)'
  g.beginPath()
  g.arc(x, y, 26, 0, 7)
  g.fill()
  g.fillStyle = '#fff'
  g.beginPath()
  g.moveTo(x - 7, y - 11)
  g.lineTo(x + 12, y)
  g.lineTo(x - 7, y + 11)
  g.fill()
}

function paintWords(
  { g, scale, colours }: Brush,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 400,
) {
  if (size * scale < 4) {
    g.fillStyle = colours.line
    g.fillRect(x, y - size * 0.3, text.length * size * 0.5, size * 0.6)
    return
  }
  g.font = `${weight} ${size}px ${FONT}`
  g.textBaseline = 'middle'
  g.fillStyle = color
  g.fillText(text, x, y)
}

function paintText(brush: Brush, c: Card, r: Rect) {
  const top = r.y + shownOf(c) + (headed(c) === null ? PAD.y : LINK_TOP)
  paintRuns(brush, linesOf(wordsOf(c), c.w - 2 * PAD.x, c.size), c.size, r.x + PAD.x, top, c.w - 2 * PAD.x)
}

function paintRuns(
  { g, scale, colours }: Brush,
  lines: TextLine[],
  size: string,
  left: number,
  top: number,
  width = Infinity,
) {
  const looks = looksOf(size)
  for (const l of lines) {
    const look = looks[l.style]
    const x = left + look.indent
    const y = top + l.y + l.height / 2
    if (look.size * scale < 4) {
      if (!l.text) continue
      g.fillStyle = colours.muted
      g.globalAlpha *= 0.45
      g.fillRect(
        x,
        y - look.size * 0.22,
        Math.min(width - look.indent, l.text.length * look.size * 0.5),
        look.size * 0.44,
      )
      g.globalAlpha /= 0.45
      continue
    }
    g.fillStyle = l.style === 'done' ? colours.muted : colours.text
    if (l.first && l.style === 'item') dot(g, left + 6, y, 2.4)
    if (l.first && (l.style === 'todo' || l.style === 'done')) paintBox(g, left + 9, y, l.style === 'done', colours)
    g.fillStyle =
      l.style === 'done' || l.style === 'small' || (size && l.style === 'text') ? colours.muted : colours.text
    g.letterSpacing = `${look.spacing}px`
    g.textBaseline = 'middle'
    const plain = g.fillStyle
    let at = x
    for (const r of l.runs) {
      g.font = (r.italic ? 'italic ' : '') + (r.bold ? boldOf(look) : look).font
      g.fillStyle = r.url ? colours.accent : plain
      g.fillText(r.text, at, y + 0.5)
      const w = g.measureText(r.text).width
      if (r.strike || l.style === 'done') g.fillRect(at, y, w, 1.2)
      at += w
    }
    g.letterSpacing = '0px'
  }
}

function paintBox(g: CanvasRenderingContext2D, x: number, y: number, done: boolean, colours: Colours) {
  g.lineWidth = 1.7
  g.strokeStyle = g.fillStyle = done ? colours.accent : colours.muted
  g.beginPath()
  g.arc(x, y, 8, 0, 7)
  if (!done) return g.stroke()
  g.fill()
  g.strokeStyle = colours.onAccent
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(x - 3.6, y + 0.2)
  g.lineTo(x - 1, y + 3)
  g.lineTo(x + 3.8, y - 2.6)
  g.stroke()
}

function paintPalette({ g, scale }: Brush, c: Card, r: Rect) {
  g.save()
  box(g, r, 10)
  g.clip()
  // The main colour is wider, as on the page.
  const share = r.w / (c.colors.length + 0.8)
  let x = r.x
  c.colors.forEach((color, i) => {
    const w = share * (i ? 1 : 1.8)
    g.fillStyle = color
    g.fillRect(x, r.y, w + 1, r.h)
    if (scale > 0.5) {
      g.fillStyle = isDark(color) ? '#fff' : '#111'
      g.font = `500 11px ${FONT}`
      g.textAlign = 'center'
      g.fillText(color.slice(1), x + w / 2, r.y + r.h - 14)
      g.textAlign = 'start'
    }
    x += w
  })
  g.restore()
}

function paintInk({ g, colours }: Brush, c: Card, r: Rect) {
  const [w, h] = c.size.split(' ').map(Number)
  g.save()
  g.translate(r.x, r.y)
  g.scale(r.w / (w || r.w), r.h / (h || r.h))
  g.strokeStyle = colours.ink[c.color] ?? colours.text
  g.lineWidth = widthOfInk(c)
  if (c.stroke === 'marker') g.globalAlpha *= MARKER
  g.lineCap = g.lineJoin = 'round'
  g.stroke(pathOf(c))
  g.restore()
}

const paths = new WeakMap<Card, Path2D>()
function pathOf(c: Card) {
  let p = paths.get(c)
  if (!p) paths.set(c, (p = new Path2D(c.path)))
  return p
}

/** The card of a wall: its name, and the wall itself, smaller. */
function paintDoor(brush: Brush, c: Card, r: Rect, depth: number) {
  const { g, colours, source } = brush
  g.save()
  box(g, r, 10)
  g.clip()
  g.fillStyle = colours.surface
  g.fillRect(r.x, r.y, r.w, HEAD)
  paintWords(brush, source.title(c.to), r.x + 42, r.y + HEAD / 2, 15, colours.text, 620)
  paintBadge(g, source.badge(c.to), r.x + 12, r.y + (HEAD - 22) / 2, 22)
  g.fillStyle = colours.line
  g.fillRect(r.x, r.y + HEAD, r.w, 1)
  if (depth < 2) paintInside(brush, c.to, r, depth + 1)
  g.restore()
}

/** What is on a wall, where its card shows it. */
export function paintInside(brush: Brush, wall: string, card: Rect, depth: number) {
  const { g, source } = brush
  const cards = source.cards(wall)
  const to = lens(card, contentOf(cards))
  g.save()
  g.translate(to.x, to.y)
  g.scale(to.m, to.m)
  paintAll({ ...brush, scale: brush.scale * to.m }, wall, depth)
  g.restore()
}

/** The box around all the cards of a wall. */
const contents = new WeakMap<Card[], Rect>()
export function contentOf(cards: Card[]): Rect {
  let r = contents.get(cards)
  if (!r) contents.set(cards, (r = bounds(cards.map(rectOf))))
  return r
}

/** A whole wall, in its own coordinates. */
export function paintAll(brush: Brush, wall: string, depth = 0) {
  const cards = brush.source.cards(wall)
  const rects = new Map(cards.map((c) => [c.id, rectOf(c)]))
  for (const c of cards) if (c.type === 'zone') paintCard(brush, c, rects.get(c.id)!, depth)
  for (const l of brush.source.lines(wall)) {
    const [a, b] = [rects.get(l.a), rects.get(l.b)]
    if (a && b) paintLine(brush, l, a, b)
  }
  for (const c of cards) if (c.type !== 'zone') paintCard(brush, c, rects.get(c.id)!, depth)
}

function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath()
  g.arc(x, y, r, 0, 7)
  g.fill()
}

function box(g: CanvasRenderingContext2D, r: Rect, radius: number) {
  g.beginPath()
  g.roundRect(r.x, r.y, r.w, r.h, radius)
}
