import { bare } from './board/inline'
import type { Card, Line } from './data/model'
import { t } from './i18n'

const MOST = 300

/** A card as one hears it: what it is, its words, and what is not seen without the wall. */
export function spoken(c: Card, title: (wall: string) => string): string {
  const words = bare(
    c.type === 'wall' ? title(c.to) : c.type === 'palette' ? c.colors.join(', ') : c.text || c.caption || c.url,
  )
    .replaceAll('\t', ', ')
    .split('\n')
    .map((l) => l.replace(/^(#+|[-*]|\[ \]) /, '').replace(/^\[x\] (.*)/, `$1 (${t.spoken.ticked})`))
    .filter(Boolean)
    .join('. ')
    .slice(0, MOST)
  const kind = t.spoken.kinds[c.type === 'zone' && c.size === 'column' ? 'column' : c.type] ?? t.note
  return [words ? `${kind}: ${words}` : kind, c.done && t.spoken.ticked, c.locked && t.spoken.locked]
    .filter(Boolean)
    .join(', ')
}

/** What one hears of the cards selected: of one, also where it is among the others and what it is connected to. */
export function selection(cards: Card[], all: Card[], lines: Line[], title: (wall: string) => string): string {
  const [one, more] = cards
  if (!one) return ''
  if (more) return t.spoken.selected(cards.length)
  const ends = lines.flatMap((l) => (l.a === one.id ? [l.b] : l.b === one.id ? [l.a] : []))
  const others = all.filter((c) => ends.includes(c.id)).map((c) => spoken(c, title).slice(0, 60))
  return [
    spoken(one, title),
    others.length && t.spoken.connected(others.slice(0, 3).join('; ')),
    t.spoken.place(all.indexOf(one) + 1, all.length),
  ]
    .filter(Boolean)
    .join('. ')
}
