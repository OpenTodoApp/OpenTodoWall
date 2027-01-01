import type { Card } from '../data/model'
import { meets, rectOf, type Point, type Rect } from './geometry'

const CELL = 1200
/** A section over more cells than this is looked at each time, rather than being put in all of them. */
const MOST = 40

/** Where the cards of a wall are, so that what is in a part of it is found without looking at them all. */
export class Near {
  readonly byId = new Map<string, Card>()
  /** Each card's place from the bottom to the top. */
  readonly order = new Map<string, number>()
  /** The sections, columns among them: there are few. */
  readonly zones: Card[] = []
  private cells = new Map<string, number[]>()
  private wide: number[] = []

  constructor(private readonly cards: Card[]) {
    cards.forEach((c, i) => {
      this.byId.set(c.id, c)
      this.order.set(c.id, i)
      if (c.type === 'zone') this.zones.push(c)
      const keys = cellsOf(rectOf(c), MOST)
      if (!keys) return void this.wide.push(i)
      for (const key of keys) {
        const cell = this.cells.get(key)
        if (cell) cell.push(i)
        else this.cells.set(key, [i])
      }
    })
  }

  /** The cards that meet a box, from the bottom to the top. */
  in(r: Rect): Card[] {
    const keys = cellsOf(r, this.cells.size)
    if (!keys) return this.cards.filter((c) => meets(rectOf(c), r))
    const found = new Set(this.wide)
    for (const key of keys) for (const i of this.cells.get(key) ?? []) found.add(i)
    return [...found]
      .filter((i) => meets(rectOf(this.cards[i]!), r))
      .sort((a, b) => a - b)
      .map((i) => this.cards[i]!)
  }

  at(p: Point): Card[] {
    return this.in({ ...p, w: 0, h: 0 })
  }
}

/** The cells a box lies on, or nothing when there are more than `most`. */
function cellsOf(r: Rect, most: number): string[] | undefined {
  const [x, y, X, Y] = [r.x, r.y, r.x + r.w, r.y + r.h].map((n) => Math.floor(n / CELL)) as [
    number,
    number,
    number,
    number,
  ]
  if (!((X - x + 1) * (Y - y + 1) <= most)) return undefined
  const keys: string[] = []
  for (let i = x; i <= X; i++) for (let j = y; j <= Y; j++) keys.push(`${i} ${j}`)
  return keys
}

const made = new WeakMap<Card[], Near>()
/** The same for the same list: the store makes a new one with each change. */
export function nearOf(cards: Card[]): Near {
  let n = made.get(cards)
  if (!n) made.set(cards, (n = new Near(cards)))
  return n
}
