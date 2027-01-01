import { isNear } from './board/colour'
import { bare } from './board/inline'
import type { Card } from './data/model'
import type { Store } from './data/store'

/** The colours to look for, and the words for them. */
export const DOTS = [
  '#8c3422',
  '#b0713a',
  '#c9a43c',
  '#5a6a35',
  '#4b8f82',
  '#6fa3c4',
  '#054372',
  '#6b4a8c',
  '#c76b8f',
  '#e0c9a8',
  '#8a8f98',
  '#1f1613',
]
const NAMES: Record<string, string> = {
  red: '#8c3422',
  rosso: '#8c3422',
  orange: '#b0713a',
  arancione: '#b0713a',
  brown: '#b0713a',
  marrone: '#b0713a',
  yellow: '#c9a43c',
  giallo: '#c9a43c',
  gold: '#c9a43c',
  oro: '#c9a43c',
  green: '#5a6a35',
  verde: '#5a6a35',
  teal: '#4b8f82',
  azzurro: '#6fa3c4',
  celeste: '#6fa3c4',
  blue: '#054372',
  blu: '#054372',
  purple: '#6b4a8c',
  viola: '#6b4a8c',
  pink: '#c76b8f',
  rosa: '#c76b8f',
  beige: '#e0c9a8',
  sand: '#e0c9a8',
  sabbia: '#e0c9a8',
  grey: '#8a8f98',
  gray: '#8a8f98',
  grigio: '#8a8f98',
  black: '#1f1613',
  nero: '#1f1613',
}
export const colourNamed = (word: string): string | undefined => NAMES[word.trim().toLowerCase()]

/** Letters without case and accents: "caffe" finds "Caffè". */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Those with a word that begins with each word written, the ones that begin with what is written first. */
export function matching<T>(all: T[], query: string, name: (one: T) => string): T[] {
  const whole = plain(query).trim()
  if (!whole) return all
  const words = whole.split(/\s+/)
  return all
    .map((one) => ({ one, name: plain(name(one)) }))
    .filter((o) => words.every((w) => ` ${o.name}`.includes(` ${w}`)))
    .sort((a, b) => Number(b.name.startsWith(whole)) - Number(a.name.startsWith(whole)))
    .map((o) => o.one)
}

export interface Found {
  card: Card
  wall: string
  text: string
}

/** The cards with all of some words in them, or of a colour, on every wall that can be opened. */
export function find(store: Store, query: string, color?: string): Found[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  const wanted = color ?? colourNamed(query)
  if (!words.length && !wanted) return []
  const open = new Map<string, boolean>()
  const found: Found[] = []
  for (const card of store.state.cards.values()) {
    if (card.gone) continue
    let ok = open.get(card.wall)
    if (ok === undefined) open.set(card.wall, (ok = store.isOpen(card.wall) && !store.isOfTemplate(card.wall)))
    if (!ok) continue
    const text =
      card.type === 'wall'
        ? (store.state.walls.get(card.to)?.title ?? '')
        : bare([card.text, card.caption].filter(Boolean).join('\n')).replaceAll('\t', '  ')
    const all = plain(`${text} ${card.url} ${card.type === 'palette' ? card.colors.join(' ') : ''}`)
    if ((wanted && isNear(card.colors, wanted)) || (!color && words.length > 0 && words.every((w) => all.includes(w))))
      found.push({ card, wall: card.wall, text })
  }
  return found
}
