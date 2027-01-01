import { type Card } from '../data/model'
import type { Draft, Store } from '../data/store'
import { bare } from './inline'
import { bounds, reading, rectOf, type Point } from './geometry'
import { asMarkdown } from './table'

/** What was copied: where the cards are, not what they are, so that nothing but a card of this Wall can come from it. */
export interface Clip {
  /** The address of the Wall they are on. */
  site: string
  ids: string[]
  cut: boolean
}
export const CLIP = 'application/x-opentodo-wall'

export function clipIn(data: string): Clip | undefined {
  try {
    const clip = JSON.parse(data) as Clip
    const isOurs = clip.site === location.origin && Array.isArray(clip.ids) && clip.ids.length > 0
    return isOurs ? { ...clip, cut: clip.cut === true } : undefined
  } catch {
    return undefined
  }
}

/** Cards as words, for any other app. A table on its own goes as cells, which a spreadsheet takes. */
export function wordsOut(cards: Card[], title: (wall: string) => string): string {
  const words = (c: Card) => {
    switch (c.type) {
      case 'zone':
        return c.text && `## ${c.text}`
      case 'table':
        return cards.length > 1 ? asMarkdown(c.text) : c.text
      case 'task':
        return `[${c.done ? 'x' : ' '}] ${c.text}`
      case 'link':
        return cards.length > 1 && c.text ? `[${bare(c.text)}](${c.url})` : c.url
      case 'palette':
        return c.colors.join(' ')
      case 'wall':
        return title(c.to)
      case 'image':
        return [c.caption || c.text, c.url].filter(Boolean).join('\n')
      default:
        return c.text
    }
  }
  return [...cards].sort(reading(60)).map(words).filter(Boolean).join('\n\n')
}

/** Whether a wall's card may go on a wall: not on its own, nor on one inside it. */
const mayGo = (store: Store, c: Card, wall: string) => c.type !== 'wall' || !store.trail(wall).includes(c.to)

const topOf = (store: Store, wall: string) => store.cardsOf(wall).reduce((z, c) => Math.max(z, c.z), 0)

/** Under everything there is on a wall: where cards go that are sent there. */
export function below(store: Store, wall: string): Point {
  const cards = store.cardsOf(wall)
  if (!cards.length) return { x: 0, y: 0 }
  const r = bounds(cards.map(rectOf))
  return { x: r.x, y: r.y + r.h + 40 }
}

/** Puts cards on a wall as they stand to one another, the first corner at `at`: the lines between them go along. Cards that were cut are back. Gives the cards that went. */
export function move(store: Store, d: Draft, cards: Card[], wall: string, at: Point): string[] {
  const go = cards.filter((c) => mayGo(store, c, wall)).sort((a, b) => a.z - b.z)
  if (!go.length) return []
  const from = bounds(go.map(rectOf))
  const ids = new Set(go.map((c) => c.id))
  const top = topOf(store, wall)
  go.forEach((c, i) => {
    const [x, y] = [Math.round(at.x + c.x - from.x), Math.round(at.y + c.y - from.y)]
    d.card(c.id, { wall, x, y, z: top + 1 + i, aside: false, gone: false })
    if (c.type === 'wall') d.wall(c.to, { gone: false })
  })
  for (const l of store.state.lines.values()) if (!l.gone && ids.has(l.a) && ids.has(l.b)) d.line(l.id, { wall })
  return [...ids]
}

/** The same, with new cards like these. A guest makes no tasks, so theirs are notes with a box. */
export function copy(store: Store, d: Draft, cards: Card[], wall: string, at: Point, guest: boolean): string[] {
  const go = cards.filter((c) => mayGo(store, c, wall)).sort((a, b) => a.z - b.z)
  if (!go.length) return []
  const from = bounds(go.map(rectOf))
  const now = new Map<string, string>()
  const top = topOf(store, wall)
  go.forEach((c, i) => {
    const like = { ...store.like(c), aside: undefined }
    if (guest && c.type === 'task')
      Object.assign(like, {
        type: 'note',
        text: wordsOut([c], () => ''),
        task: undefined,
        done: undefined,
        due: undefined,
      })
    now.set(
      c.id,
      d.add('card', {
        ...Object.fromEntries(Object.entries(like).filter(([, v]) => v !== undefined)),
        ...(c.type === 'wall' && { to: store.copyWall(d, c.to) }),
        wall,
        x: Math.round(at.x + c.x - from.x),
        y: Math.round(at.y + c.y - from.y),
        z: top + 1 + i,
      }),
    )
  })
  for (const l of store.state.lines.values()) {
    const [a, b] = [now.get(l.a), now.get(l.b)]
    if (!l.gone && a && b) d.add('line', { ...store.likeLine(l), wall, a, b })
  }
  return [...now.values()]
}
