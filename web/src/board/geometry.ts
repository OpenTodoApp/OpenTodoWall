import type { Card, Line } from '../data/model'
import { aboutLine } from '../data/files'
import { t } from '../i18n'
import { layOut } from './table'
import { heightOf, linesOf, SMALL } from './text'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export interface Point {
  x: number
  y: number
}
/** Where the board looks: a point of the wall is on the screen at x + X·z, y + Y·z. */
export interface Camera {
  x: number
  y: number
  z: number
}

export const PAD = { x: 15, y: 13 }
export const HEAD = 40
/** From the top of a link's card to its title. */
export const LINK_TOP = 36
/** The picture of a link's page is as wide as the card, in the shape pages make them for. */
export const shownOf = (c: Card) => (c.type === 'link' && c.picture ? Math.round(c.w * 0.525) : 0)

const heights = new WeakMap<Card, number>()
/** How tall a card is: as it was made, or as its text needs. */
export function heightOfCard(c: Card): number {
  if (c.type === 'table') return layOut(c.text, c.w).height
  if (!isWords(c)) return (c.h || 120) + captionHeight(c)
  let h = heights.get(c)
  if (h === undefined) {
    const text = heightOf(linesOf(wordsOf(c), c.w - 2 * PAD.x, c.size))
    h = text + 2 * PAD.y + (headed(c) === null ? 0 : LINK_TOP - PAD.y) + shownOf(c)
    heights.set(c, h)
  }
  return h
}

export const CAPTION_PAD = { x: 12, y: 9 }
export const captionLines = (c: Card) => linesOf(c.caption, c.w - 2 * CAPTION_PAD.x, 'caption')
/** How much taller a picture's card is than the picture. */
export const captionHeight = (c: Card) =>
  c.caption && hasPicture(c) ? heightOf(captionLines(c)) + 2 * CAPTION_PAD.y : 0
export const hasPicture = (c: Card) => !!c.picture && (c.type === 'image' || c.type === 'file')

/** Whether a card is as tall as its words. */
export const isWords = (c: Card) =>
  c.type === 'table' || c.type === 'note' || c.type === 'link' || c.type === 'task' || (c.type === 'file' && !c.picture)

/** The small line above a card's name: the site of a link, the kind and size of a file. */
export function headed(c: Card): string | null {
  if (c.type === 'file' && !c.picture) return aboutLine(c)
  if (c.type !== 'link') return null
  try {
    return new URL(c.url).hostname.replace(/^www\./, '')
  } catch {
    return c.url
  }
}

/** What a card says, as the lines of a note are written: a link has its name for a headline, a task is one box to tick. */
export function wordsOf(c: Card): string {
  if (c.type === 'link' || c.type === 'file') return `# ${c.text || c.url}`
  if (c.type === 'task') return `[${c.done ? 'x' : ' '}] ${c.text}${c.due ? `\n${SMALL}${t.day(c.due)}` : ''}`
  return c.text
}

const rects = new WeakMap<Card, Rect>()
export function rectOf(c: Card): Rect {
  let r = rects.get(c)
  if (!r) rects.set(c, (r = { x: c.x, y: c.y, w: c.w, h: heightOfCard(c) }))
  return r
}

export function bounds(rects: Rect[]): Rect {
  if (!rects.length) return { x: 0, y: 0, w: 900, h: 600 }
  let [x, y, X, Y] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const r of rects) {
    x = Math.min(x, r.x)
    y = Math.min(y, r.y)
    X = Math.max(X, r.x + r.w)
    Y = Math.max(Y, r.y + r.h)
  }
  return { x, y, w: X - x, h: Y - y }
}

export const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const holds = (a: Rect, p: Point) => p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h
export const clamp = (v: number, from: number, to: number) => Math.max(from, Math.min(to, v))

/** The cards whose middle is in a zone: they move with it, and are tidied inside it. */
export function inside(zone: Card, cards: Card[]): Card[] {
  const z = rectOf(zone)
  return cards.filter((c) => {
    if (c.type === 'zone') return false
    const r = rectOf(c)
    return holds(z, { x: r.x + r.w / 2, y: r.y + r.h / 2 })
  })
}

/** The order a wall is read in: rows from the top, each from the left. */
export const reading =
  (slack: number) =>
  (a: { x: number; y: number }, b: { x: number; y: number }): number =>
    Math.abs(a.y - b.y) > slack ? a.y - b.y : a.x - b.x

export interface Curve {
  from: Point
  c1: Point
  c2: Point
  to: Point
  mid: Point
  /** The way the tip points, in radians. */
  turn: number
}

/** The line between two cards, from the sides that face each other. */
export function curve(a: Rect, b: Rect): Curve {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 }
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const flat = Math.max(b.x - a.x - a.w, a.x - b.x - b.w) >= Math.max(b.y - a.y - a.h, a.y - b.y - b.h)
  const s = (flat ? Math.sign(cb.x - ca.x) : Math.sign(cb.y - ca.y)) || 1
  const from = flat ? { x: ca.x + (s * a.w) / 2, y: ca.y } : { x: ca.x, y: ca.y + (s * a.h) / 2 }
  const to = flat ? { x: cb.x - s * (b.w / 2 + 3), y: cb.y } : { x: cb.x, y: cb.y - s * (b.h / 2 + 3) }
  const k = s * Math.max(26, Math.abs(flat ? to.x - from.x : to.y - from.y) / 2)
  const c1 = flat ? { x: from.x + k, y: from.y } : { x: from.x, y: from.y + k }
  const c2 = flat ? { x: to.x - k, y: to.y } : { x: to.x, y: to.y - k }
  const turn = flat ? (s > 0 ? 0 : Math.PI) : (s * Math.PI) / 2
  const line = { from, c1, c2, to, turn }
  return { ...line, mid: along(line, 0.5) }
}

export function along(c: Pick<Curve, 'from' | 'c1' | 'c2' | 'to'>, t: number): Point {
  const u = 1 - t
  const at = (k: 'x' | 'y') => u ** 3 * c.from[k] + 3 * u * u * t * c.c1[k] + 3 * u * t * t * c.c2[k] + t ** 3 * c.to[k]
  return { x: at('x'), y: at('y') }
}

export function distance(c: Curve, p: Point): number {
  let best = Infinity
  for (let i = 0; i <= 24; i++) {
    const q = along(c, i / 24)
    best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y))
  }
  return best
}

export function lineAt(
  lines: Line[],
  rect: (id: string) => Rect | undefined,
  p: Point,
  near: number,
): Line | undefined {
  let found: Line | undefined
  for (const l of lines) {
    const [a, b] = [rect(l.a), rect(l.b)]
    if (!a || !b) continue
    // The points are sampled, so the reach is at least half the way between two of them.
    const c = curve(a, b)
    const d = distance(c, p)
    if (d < Math.max(near, Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y) / 48)) {
      near = d
      found = l
    }
  }
  return found
}

export interface Guide {
  axis: 'x' | 'y'
  at: number
  from: number
  to: number
}

/** How far to move a box so that it lines up with others, and the lines to show for it. */
export function snap(box: Rect, others: Rect[], reach: number): { dx: number; dy: number; guides: Guide[] } {
  const moved = { dx: 0, dy: 0, guides: [] as Guide[] }
  for (const [axis, size, other, across] of [
    ['x', 'w', 'y', 'h'],
    ['y', 'h', 'x', 'w'],
  ] as const) {
    let best = reach
    let by = 0
    let guide: Guide | undefined
    for (const r of others)
      for (const mine of [0, 0.5, 1])
        for (const theirs of [0, 0.5, 1]) {
          const to = r[axis] + r[size] * theirs
          const d = to - (box[axis] + box[size] * mine)
          if (Math.abs(d) >= best) continue
          best = Math.abs(d)
          by = d
          guide = {
            axis,
            at: to,
            from: Math.min(r[other], box[other]),
            to: Math.max(r[other] + r[across], box[other] + box[across]),
          }
        }
    moved[axis === 'x' ? 'dx' : 'dy'] = by
    if (guide) moved.guides.push(guide)
  }
  return moved
}

/** Where a nested wall's own coordinates land inside its card: what the card shows is the wall itself, only smaller. */
export function lens(card: Rect, content: Rect): { m: number; x: number; y: number } {
  const pad = 14
  const m = Math.min((card.w - 2 * pad) / content.w, (card.h - HEAD - 2 * pad) / content.h, 1)
  return {
    m,
    x: card.x + (card.w - content.w * m) / 2 - content.x * m,
    y: card.y + HEAD + (card.h - HEAD - content.h * m) / 2 - content.y * m,
  }
}

/** A drawing's points as a smooth path. */
export function smooth(points: Point[]): string {
  const at = (p: Point) => `${round(p.x)} ${round(p.y)}`
  if (points.length < 3) return `M${at(points[0]!)}L${at(points.at(-1)!)}`
  let d = `M${at(points[0]!)}`
  for (let i = 1; i < points.length - 1; i++) {
    const [p, q] = [points[i]!, points[i + 1]!]
    d += `Q${at(p)} ${at({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })}`
  }
  return d + `L${at(points.at(-1)!)}`
}
const round = (v: number) => Math.round(v * 10) / 10
