import type { Card } from '../data/model'
import type { Store } from '../data/store'
import { heightOfCard, holds, reading, rectOf } from './geometry'

/** A column is a section that keeps its cards one under the other, as wide as it is. Each card has its place as on the
 * rest of the wall, so an app that knows no columns shows the same: here they are put in order after every step. */
export const COLUMN = 'column'
export const EDGE = 22
export const TITLE = 66
export const GAP = 12
export const WIDTH = 314
const LEAST = 130

export const isColumn = (c: Card | undefined) => c?.type === 'zone' && c.size === COLUMN

/** What a column puts in order: a drawing lies over it, where it was drawn. */
export const inOrder = (c: Card) => c.type !== 'zone' && c.type !== 'ink'

const middle = (c: Card) => {
  const r = rectOf(c)
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
}

/** The cards of a column in order, each in its place, and the column as tall as they need. */
export function stacked(zone: Card, cards: Card[]): { zone: Card; cards: Card[] } {
  const w = zone.w - 2 * EDGE
  let y = zone.y + TITLE
  const placed = cards.map((c) => {
    const next = { ...c, x: zone.x + EDGE, y, w }
    // What has a shape keeps it; a palette keeps its height; words find their own.
    if (c.h && c.type !== 'palette') next.h = Math.round((c.h * w) / c.w)
    y += heightOfCard(next) + GAP
    return next
  })
  return { zone: { ...zone, h: Math.max(LEAST, Math.round(y - GAP + EDGE - zone.y)) }, cards: placed }
}

/** What the columns of a wall make of a step: `after` has the cards it touched as it leaves them, new ones too, and the
 * answer every card that then has another place. A card is in the column it was in, unless it was moved; one that was
 * moved is where its middle is. */
export function settled(before: Card[], after: Map<string, Card>): Map<string, Card> {
  const made = new Map<string, Card>()
  // Most walls have none, and a large one is not gone through for it.
  if (!before.some(isColumn) && ![...after.values()].some(isColumn)) return made
  const was = new Map(before.map((c) => [c.id, c]))
  const now = new Map(was)
  for (const [id, c] of after) now.set(id, c)
  const zones = [...now.values()].filter((c) => isColumn(c) && !c.gone)
  if (!zones.length) return made
  const taken = new Set<string>()
  const all = [...now.values()].filter((c) => inOrder(c) && !c.gone)
  for (const zone of zones) {
    const old = was.get(zone.id)
    const box = rectOf(zone)
    let touched = after.has(zone.id)
    const mine: { c: Card; x: number; y: number }[] = []
    for (const c of all) {
      const o = was.get(c.id)
      const stays = !!o && o.x === c.x && o.y === c.y
      const held = !!old && !!o && holds(rectOf(old), middle(o))
      const isIn = !taken.has(c.id) && (stays && old ? held : holds(box, middle(c)))
      // One that left leaves a gap.
      if (after.has(c.id) && (isIn || held)) touched = true
      if (!isIn) continue
      taken.add(c.id)
      // One that grew is where it was among the others.
      mine.push({ c, ...middle(stays ? o : c) })
    }
    for (const c of after.values()) {
      const o = was.get(c.id)
      if (c.gone && inOrder(c) && o && old && holds(rectOf(old), middle(o))) touched = true
    }
    if (!touched) continue
    // What becomes a column is read as it stood: in rows.
    mine.sort(isColumn(old) || !old ? (a, b) => a.y - b.y || a.x - b.x : reading(60))
    const next = stacked(
      zone,
      mine.map((m) => m.c),
    )
    made.set(zone.id, next.zone)
    for (const c of next.cards) made.set(c.id, c)
  }
  return made
}

/** The column a card is in, or the one at a point. */
export function columnOf(cards: Card[], at: Card | { x: number; y: number }): Card | undefined {
  const p = 'id' in at ? middle(at) : at
  if ('id' in at && at.type === 'zone') return isColumn(at) ? at : undefined
  if ('id' in at && at.type === 'ink') return undefined
  return cards.find((c) => isColumn(c) && holds(rectOf(c), p))
}

/** Keeps the columns in order, whoever writes: the board, the page of a phone, an import. */
export function keepColumns(store: Store) {
  store.settle = (d) => {
    const after = new Map<string, Card>()
    for (const w of d.writes) {
      if (w.kind !== 'card') continue
      const c = after.get(w.entity) ?? store.state.cards.get(w.entity) ?? store.blank(w.entity)
      after.set(w.entity, { ...c, [w.field]: w.value } as Card)
    }
    const walls = new Set<string>()
    for (const [id, c] of after) {
      walls.add(c.wall)
      const from = store.state.cards.get(id)?.wall
      if (from) walls.add(from)
    }
    for (const wall of walls) {
      const here = new Map<string, Card>()
      for (const [id, c] of after) {
        if (c.wall === wall && !c.aside) here.set(id, c)
        else if (store.state.cards.get(id)?.wall === wall) here.set(id, { ...c, gone: true })
      }
      for (const c of settled(store.cardsOf(wall), here).values()) d.card(c.id, { x: c.x, y: c.y, w: c.w, h: c.h })
    }
  }
}
