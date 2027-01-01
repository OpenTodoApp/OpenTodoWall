import type { Card } from '../data/model'
import { hueOf } from './colour'
import { inOrder, isColumn, settled } from './columns'
import { bounds, clamp, heightOfCard, inside, reading, rectOf, type Rect } from './geometry'

export type Order = 'reading' | 'colour'
const GAP = 20
const WIDTH = 270
/** Inside a zone: the sides, and the room for its title. */
const SIDE = 22
const TITLE = 66

/** Puts cards into columns of equal width, each filled from the shortest one, and says how far down they go. */
export function pack(
  cards: Card[],
  order: Order,
  x: number,
  y: number,
  width: number,
): { cards: Card[]; bottom: number } {
  const n = clamp(Math.round((width + GAP) / (WIDTH + GAP)), 1, Math.max(1, cards.length))
  const w = Math.round((width - GAP * (n - 1)) / n)
  const columns = Array<number>(n).fill(y)
  const read = reading(90)
  const sorted = [...cards].sort((a, b) => (order === 'colour' ? hueOf(a.colors) - hueOf(b.colors) : 0) || read(a, b))
  const placed = sorted.map((c) => {
    const k = columns.indexOf(Math.min(...columns))
    const next = { ...c, x: x + k * (w + GAP), y: columns[k]!, w: c.size === 'big' ? Math.max(c.w, w) : w }
    // Pictures, drawings and walls keep their shape; a palette keeps its height; text finds its own.
    if (c.h && c.type !== 'palette') next.h = Math.round((c.h * w) / c.w)
    columns[k]! += heightOfCard(next) + GAP
    return next
  })
  return { cards: placed, bottom: cards.length ? Math.max(...columns) - GAP : y }
}

const areaOf = (cards: Card[]) => cards.reduce((sum, c) => sum + (c.w + GAP) * (heightOfCard(c) + GAP), 0)

/** The same cards, in order. With a selection only it moves: a zone keeps its place and tidies what is in it. Headlines
 * and drawings stay where the person put them, unless they are chosen. */
export function tidy(all: Card[], chosen: Card[], order: Order): Card[] {
  const fill = (zone: Card, its: Card[], x: number, y: number, w: number): Card[] => {
    let cards = its
    if (isColumn(zone)) {
      const over = its.filter((c) => !inOrder(c)).map((c) => ({ ...c, x: c.x + x - zone.x, y: c.y + y - zone.y }))
      cards = its.filter(inOrder)
      // By colour the order is another; as one reads, it is the one it has.
      const one = order === 'colour' ? pack(cards, order, x + SIDE, y + TITLE, WIDTH).cards : cards
      const moved = one.map((c) => ({
        ...c,
        x: c.x + (order === 'colour' ? 0 : x - zone.x),
        y: c.y + (order === 'colour' ? 0 : y - zone.y),
      }))
      return [...settled([], new Map([{ ...zone, x, y }, ...moved].map((c) => [c.id, c]))).values(), ...over]
    }
    const p = pack(cards, order, x + SIDE, y + TITLE, w - 2 * SIDE)
    return [{ ...zone, x, y, w, h: Math.max(140, p.bottom - y + SIDE) }, ...p.cards]
  }
  const zones = chosen.filter((c) => c.type === 'zone')
  const loose = chosen.filter((c) => c.type !== 'zone')
  if (chosen.length && (zones.length || loose.length > 1)) {
    const done = zones.flatMap((z) => fill(z, inside(z, all), z.x, z.y, z.w))
    const taken = new Set(done.map((c) => c.id))
    const rest = loose.filter((c) => !taken.has(c.id))
    if (rest.length < 2) return done
    const b = bounds(rest.map(rectOf))
    return [...done, ...pack(rest, order, b.x, b.y, clamp(Math.sqrt(areaOf(rest) * 1.6), WIDTH, 2400)).cards]
  }

  const rows = all.filter((c) => c.type === 'zone').sort(reading(200))
  const lots = rows.map((z) => inside(z, all))
  const taken = new Set(lots.flat().map((c) => c.id))
  const free = all.filter((c) => c.type !== 'zone' && c.type !== 'ink' && c.size !== 'big' && !taken.has(c.id))
  if (!rows.length) {
    if (!free.length) return []
    const b = bounds(free.map(rectOf))
    return pack(free, order, b.x, b.y, clamp(Math.sqrt(areaOf(free) * 1.5), 560, 6000)).cards
  }
  // The zones stand side by side, each as wide as what is in it asks for, in rows as long as the wall is wide.
  const at: Rect = bounds(rows.map(rectOf))
  const wide = lots.map((l, i) => {
    if (isColumn(rows[i])) return rows[i]!.w
    const n = clamp(Math.ceil(Math.sqrt(l.length)), 1, 6)
    return n * WIDTH + (n - 1) * GAP + 2 * SIDE
  })
  const most = Math.max(
    ...wide,
    Math.sqrt(lots.reduce((sum, l, i) => sum + Math.max(wide[i]! * 200, areaOf(l) * 1.3), 0) * 1.7),
  )
  const done: Card[] = []
  let [x, y, deep] = [at.x, at.y, 0]
  rows.forEach((zone, i) => {
    const w = wide[i]!
    if (x > at.x && x + w > at.x + most) {
      x = at.x
      y += deep + 40
      deep = 0
    }
    const cards = fill(zone, lots[i]!, x, y, w)
    done.push(...cards)
    deep = Math.max(deep, cards[0]!.h)
    x += w + 40
  })
  if (free.length)
    done.push(
      ...pack(free, order, at.x, y + deep + 40, clamp(free.length * (WIDTH + GAP) - GAP, WIDTH, Math.max(most, WIDTH)))
        .cards,
    )
  return done
}
