import type { Card } from '../data/model'
import { heightOfCard, type Point } from './geometry'

/** The colours of a pen, '' for that of the words, as a file has them; the app's are --color-ink-… in index.css. */
export const INKS = ['', 'red', 'orange', 'green', 'blue', 'purple'] as const
export const HEX: Record<string, string> = {
  '': '#808080',
  red: '#d6453d',
  orange: '#e08a1e',
  green: '#2f9e62',
  blue: '#2f74d0',
  purple: '#8b5cc7',
}
/** What one draws with: how wide the line is, on the wall. */
export const STROKES = { fine: 2, '': 4, broad: 9, marker: 22 } as const
export type Stroke = keyof typeof STROKES
export const isStroke = (s: string): s is Stroke => s in STROKES
export const widthOfInk = (c: { stroke: string }) => (isStroke(c.stroke) ? STROKES[c.stroke] : 4)
/** What is under a marker can still be read. */
export const MARKER = 0.4

/** Leaves out the points that say nothing: a hand gives hundreds, a line needs few. */
export function thinned(points: Point[], apart: number): Point[] {
  const out = points.slice(0, 1)
  for (const p of points) {
    const last = out.at(-1)!
    if (Math.hypot(p.x - last.x, p.y - last.y) >= apart) out.push(p)
  }
  const [end, last] = [points.at(-1), out.at(-1)]
  if (end && last !== end) out.push(end)
  return out
}

const known = new WeakMap<Card, Point[]>()
/** The points a drawing goes through, where it is on the wall. */
function pointsOf(c: Card): Point[] {
  let all = known.get(c)
  if (!all) {
    const [w, h] = c.size.split(' ').map(Number)
    const [kx, ky] = [c.w / (w || c.w), heightOfCard(c) / (h || heightOfCard(c))]
    const n = (c.path.match(/-?[\d.]+/g) ?? []).map(Number)
    all = []
    for (let i = 0; i + 1 < n.length; i += 2) all.push({ x: c.x + n[i]! * kx, y: c.y + n[i + 1]! * ky })
    known.set(c, all)
  }
  return all
}

/** Whether a drawing passes near a point. */
export function passes(c: Card, p: Point, reach: number): boolean {
  const all = pointsOf(c)
  const most = reach + widthOfInk(c) / 2
  return all.some((a, i) => {
    const b = all[i + 1] ?? a
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(a.x + k * dx - p.x, a.y + k * dy - p.y) <= most
  })
}
