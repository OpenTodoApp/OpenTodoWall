import type { Card } from '../data/model'
import { bounds, inside, rectOf } from './geometry'

export const ALIGNS = ['left', 'centre', 'right', 'top', 'middle', 'bottom', 'across', 'down'] as const
/** To an edge or the middle of all of them, or with as much room between them from side to side, or from top to bottom. */
export type Align = (typeof ALIGNS)[number]
const GAP = 20

/** Where the cards chosen go. A section takes what is in it along. */
export function aligned(all: Card[], chosen: Card[], how: Align): Map<string, { x: number; y: number }> {
  const within = new Map<string, Card[]>(chosen.filter((c) => c.type === 'zone').map((z) => [z.id, inside(z, all)]))
  const taken = new Set([...within.values()].flat().map((c) => c.id))
  const units = chosen.filter((c) => !taken.has(c.id))
  const box = bounds(units.map(rectOf))
  const to = new Map<string, { x: number; y: number }>()
  const put = (c: Card, dx: number, dy: number) => {
    for (const o of [c, ...(within.get(c.id) ?? [])]) to.set(o.id, { x: Math.round(o.x + dx), y: Math.round(o.y + dy) })
  }
  if (how === 'across' || how === 'down') {
    const [at, size] = how === 'across' ? (['x', 'w'] as const) : (['y', 'h'] as const)
    units.sort((a, b) => rectOf(a)[at] - rectOf(b)[at])
    const full = units.reduce((sum, c) => sum + rectOf(c)[size], 0)
    // Cards that do not fit beside each other get room.
    const room = units.length > 1 ? (box[size] - full) / (units.length - 1) : 0
    const gap = room < 0 ? GAP : room
    let next = box[at]
    for (const c of units) {
      const by = next - rectOf(c)[at]
      put(c, how === 'across' ? by : 0, how === 'down' ? by : 0)
      next += rectOf(c)[size] + gap
    }
    return to
  }
  for (const c of units) {
    const r = rectOf(c)
    if (how === 'left') put(c, box.x - r.x, 0)
    else if (how === 'centre') put(c, box.x + box.w / 2 - r.x - r.w / 2, 0)
    else if (how === 'right') put(c, box.x + box.w - r.x - r.w, 0)
    else if (how === 'top') put(c, 0, box.y - r.y)
    else if (how === 'middle') put(c, 0, box.y + box.h / 2 - r.y - r.h / 2)
    else put(c, 0, box.y + box.h - r.y - r.h)
  }
  return to
}
