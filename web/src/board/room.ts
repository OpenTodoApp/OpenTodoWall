import type { Card } from '../data/model'
import { isColumn } from './columns'
import { inside, meets, rectOf, type Rect } from './geometry'

const GAP = 20

/** Where the cards under some that grow go, so that none is covered: down, as little as it takes, and their sections grow
 * with them. What is in a column has its place from it. */
export function roomFor(cards: Card[], grown: Card[]): Map<string, Partial<Card>> {
  const zones = cards.filter((c) => c.type === 'zone')
  const settled = new Set(zones.filter((z) => isColumn(z)).flatMap((z) => inside(z, cards).map((c) => c.id)))
  const was = new Map(cards.map((c) => [c.id, rectOf(c)]))
  const now = new Map(was)
  const pushed = new Map<string, Partial<Card>>()
  const waiting = grown.filter((c) => !settled.has(c.id)).sort((a, b) => a.y - b.y)
  for (const c of waiting) now.set(c.id, { ...now.get(c.id)!, h: rectOf(c).h })
  for (const c of waiting) {
    const [old, next] = [was.get(c.id)!, now.get(c.id)!]
    for (const o of cards) {
      const r = now.get(o.id)!
      const isUnder = was.get(o.id)!.y >= old.y + old.h - 1
      if (o.id === c.id || !isUnder || o.type === 'zone' || o.locked || settled.has(o.id) || !meets(next, r)) continue
      const y = Math.round(next.y + next.h + GAP)
      now.set(o.id, { ...r, y })
      pushed.set(o.id, { y })
      waiting.push(o)
    }
  }
  for (const z of zones) {
    if (isColumn(z)) continue
    const end = (r: Rect) => r.y + r.h + GAP
    const most = Math.max(
      0,
      ...inside(z, cards).map((c) => (now.get(c.id) === was.get(c.id) ? 0 : end(now.get(c.id)!))),
    )
    if (most > z.y + z.h) pushed.set(z.id, { h: Math.round(most - z.y) })
  }
  return pushed
}
