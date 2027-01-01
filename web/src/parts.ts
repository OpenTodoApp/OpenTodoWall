import { inside, reading } from './board/geometry'
import { contentOf } from './board/paint'
import type { Card } from './data/model'

/** The sections of a wall and what is in none, each as blocks: pictures that follow one another make one. */
export function partsOf(cards: Card[]): { zone?: Card; blocks: Card[][] }[] {
  const read = reading(60)
  const zones = cards.filter((c) => c.type === 'zone').sort(reading(200))
  const taken = new Set<string>()
  const parts = zones.map((zone) => {
    const mine = inside(zone, cards).filter((c) => !taken.has(c.id))
    for (const c of mine) taken.add(c.id)
    return { zone: zone as Card | undefined, y: zone.y, x: zone.x, blocks: blocksOf(mine.sort(read)) }
  })
  const rest = cards.filter((c) => c.type !== 'zone' && !taken.has(c.id)).sort(read)
  const first = contentOf(rest.length ? rest : cards)
  if (rest.length) parts.unshift({ zone: undefined, x: first.x, y: first.y, blocks: blocksOf(rest) })
  return parts
}

function blocksOf(cards: Card[]): Card[][] {
  const blocks: Card[][] = []
  for (const c of cards) {
    const last = blocks.at(-1)
    if (c.type === 'image' && last?.[0]?.type === 'image') last.push(c)
    else blocks.push([c])
  }
  return blocks
}
