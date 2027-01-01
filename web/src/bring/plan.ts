import { COLUMN, EDGE, GAP, TITLE } from '../board/columns'
import { heightOfCard, inside, isWords, rectOf } from '../board/geometry'
import type { Added } from '../data/pictures'
import type { Card, Line } from '../data/model'
import type { Draft, Store } from '../data/store'

/** A card to be made. */
export interface Piece extends Partial<Omit<Card, 'id' | 'wall'>> {
  key: string
  /** `picture` and `file` are a file of the plan or an address, `to` the key of a wall of the plan. */
  picture?: string
  /** The column it stands in, under the ones before it. */
  column?: string
}

export interface PlannedWall {
  title: string
  /** Its symbol and its colour, when it has them. */
  icon?: string
  color?: string
  pieces: Piece[]
  lines: ({ a: string; b: string; text: string } & Partial<Pick<Line, 'color' | 'style' | 'ends'>>)[]
}

/** What another app's files say, before anything is written: walls with their cards, one of them the first. */
export interface Plan {
  first: string
  walls: Map<string, PlannedWall>
  /** Pictures and files that came along, by the name the pieces use; the others are at an address. */
  files: Map<string, Blob>
  /** How many things Wall has no place for. */
  left: number
}

export const emptyPlan = (first: string): Plan => ({ first, walls: new Map(), files: new Map(), left: 0 })
export const newPlanned = (title: string): PlannedWall => ({ title: title.slice(0, 500), pieces: [], lines: [] })

export const isWeb = (address: unknown): address is string =>
  typeof address === 'string' && /^https?:\/\//.test(address) && URL.canParse(address)

export function countOf(plan: Plan) {
  const pieces = [...plan.walls.values()].flatMap((w) => w.pieces)
  return { walls: plan.walls.size, cards: pieces.length, pictures: picturesIn(plan).length, files: filesIn(plan).size }
}

/** The pictures the plan needs, each once. */
export const picturesIn = (plan: Plan) => [
  ...new Set([...plan.walls.values()].flatMap((w) => w.pieces.flatMap((p) => (p.picture ? [p.picture] : [])))),
]

/** The files that are not pictures, each once, with their names. */
export const filesIn = (plan: Plan) =>
  new Map(
    [...plan.walls.values()].flatMap((w) => w.pieces.flatMap((p) => (p.file ? [[p.file, p.text ?? '']] : []))) as [
      string,
      string,
    ][],
  )

/** What a plan needed and could be had: pictures, and the cards of files. */
export interface Had {
  pictures: Map<string, Added>
  files: Map<string, Partial<Card>>
}

/** A plan on a store, as one step. With a place, the first wall gets a card there; without one it stands alone. A
 * picture that could not be had leaves its address, so that nothing goes missing in silence. */
export function put(store: Store, plan: Plan, had: Had, place?: { wall: string } & Partial<Card>) {
  const ids = new Map<string, string>()
  let door = ''
  store.edit((d) => {
    for (const [key, w] of plan.walls) ids.set(key, d.add('wall', { title: w.title }))
    if (place) door = d.add('card', { w: 380, h: 270, ...place, type: 'wall', to: ids.get(plan.first)! })
    const doors = new Set([plan.first])
    for (const [key, w] of plan.walls)
      write(
        d,
        ids.get(key)!,
        w.pieces.map((p) => cardOf(p, had, ids, doors, plan)),
        w.lines,
      )
  })
  return { wall: ids.get(plan.first)!, door }
}

function write(d: Draft, wall: string, all: Made[], lines: PlannedWall['lines']) {
  const made = new Map<string, string>()
  laidOut(all).forEach(({ card: { id: _, ...c }, key }, i) => made.set(key, d.add('card', { ...c, wall, z: i })))
  for (const { a: from, b: to, ...l } of lines) {
    const [a, b] = [made.get(from), made.get(to)]
    const looks = Object.fromEntries(Object.entries(l).filter(([k, v]) => v || k === 'text'))
    if (a && b && a !== b) d.add('line', { wall, a, b, ...looks })
  }
}

/** Puts what is planned on a wall that is there and empty, with its name unless the person gave it one. */
export function fill(store: Store, wall: string, { title, icon, color, pieces, lines }: PlannedWall, rename: boolean) {
  store.edit((d) => {
    if (rename) d.wall(wall, { title, ...(icon && { icon }), ...(color && { color }) })
    write(d, wall, pieces.map(planned), lines)
  })
}

export interface Made {
  key: string
  column?: string
  /** How tall it was where it came from; 0 when that is not known. */
  was: number
  card: Card
}

const BLANK = { id: '', wall: '', x: 0, y: 0, w: 280, h: 0, z: 0, text: '', colors: [], size: '', url: '' }

/** A piece that needs nothing from elsewhere: no picture, no other wall. */
export const planned = ({ key, column, to: _, ...said }: Piece): Made => ({
  key,
  column,
  was: said.h ?? 0,
  card: { ...BLANK, type: 'note', ...said } as Card,
})

function cardOf(p: Piece, had: Had, ids: Map<string, string>, doors: Set<string>, plan: Plan): Made {
  const { picture, file: name, to, ...said } = p
  const made = planned(said)
  const c = made.card
  if (p.type === 'image') {
    const file = had.pictures.get(picture ?? '')
    if (file) {
      Object.assign(c, { picture: file.picture, colors: file.colors })
      if (file.original) Object.assign(c, { original: file.original, size: file.size })
      c.h ||= Math.max(20, Math.round((c.w * file.h) / file.w))
    } else {
      const address = isWeb(picture) ? picture : c.url
      Object.assign(c, address ? { type: 'link', url: address } : { type: 'note', url: '' }, { h: 0 })
      c.text ||= isWeb(address) ? new URL(address).hostname : (picture?.split('/').at(-1) ?? '')
    }
  }
  if (p.type === 'file') {
    const file = had.files.get(name ?? '')
    const seen = had.pictures.get(picture ?? '')
    if (file) {
      const own = file.picture ? { h: Math.round((c.w * file.h!) / file.w!) } : { h: 0 }
      Object.assign(c, file, own, { w: c.w, text: c.text || file.text })
      if (seen && !file.picture)
        Object.assign(c, { picture: seen.picture, colors: seen.colors, h: Math.round((c.w * seen.h) / seen.w) })
    } else {
      const address = isWeb(name) ? name : c.url
      Object.assign(c, address ? { type: 'link', url: address } : { type: 'note', url: '' }, { h: 0 })
      c.text ||= name?.split('/').at(-1) ?? ''
    }
  }
  if (p.type === 'wall') {
    const wall = ids.get(to ?? '')
    // A wall is in one place: what points to it from a second one is a note with its name.
    if (wall && !doors.has(to!)) {
      doors.add(to!)
      c.to = wall
    } else Object.assign(c, { type: 'note', h: 0, text: `→ ${c.text || plan.walls.get(to ?? '')?.title || ''}` })
    if (c.to) c.text = ''
  }
  if (isWords(c)) c.h = 0
  return made
}

/** Gives every card its place: columns one card under the other, and what a card that is taller here would now cover
 * moves down. What lay over something before still does. */
export function laidOut(all: Made[]): Made[] {
  const at = new Map(all.map((m) => [m.key, m]))
  const columns = new Map<string, Made[]>()
  for (const m of all) {
    const of = m.column && at.get(m.column)
    if (!of) continue
    columns.set(m.column!, [...(columns.get(m.column!) ?? []), m])
    const wide = m.card.w
    m.card.w = of.card.w - 2 * EDGE
    if (m.card.type === 'image' && m.card.h) m.card.h = Math.round((m.card.h * m.card.w) / wide)
  }
  const stand = (key: string) => {
    const zone = at.get(key)!.card
    let y = zone.y + TITLE
    for (const { card } of columns.get(key)!) {
      Object.assign(card, { x: zone.x + EDGE, y })
      y += heightOfCard({ ...card }) + GAP
    }
    zone.h = Math.max(120, Math.round(y - GAP + EDGE - zone.y))
    zone.size = COLUMN
  }
  for (const key of columns.keys()) stand(key)

  // The groups that are only drawn around cards keep them.
  const cards = all.map((m) => m.card)
  const groups = all
    .filter((m) => m.card.type === 'zone' && !columns.has(m.key))
    .map((m) => ({ zone: m.card, holds: inside(m.card, cards) }))

  const units = all
    .filter((m) => !(m.column && at.has(m.column)) && !groups.some((g) => g.zone === m.card))
    .map((m) => ({ m, x: m.card.x, y0: m.card.y, w: m.card.w, h: heightOfCard({ ...m.card }) }))
    .sort((a, b) => a.y0 - b.y0)
  units.forEach((u, i) => {
    for (const p of units.slice(0, i)) {
      const below = u.y0 > p.y0 + 20 && (!p.m.was || u.y0 >= p.y0 + p.m.was - 2)
      const beside = u.x >= p.x + p.w || p.x >= u.x + u.w
      const end = p.m.card.y + p.h
      if (below && !beside && p.h > p.m.was && u.m.card.y < end + GAP) u.m.card.y = Math.round(end + GAP)
    }
    if (columns.has(u.m.key)) stand(u.m.key)
  })
  for (const { zone, holds } of groups)
    for (const c of holds) {
      const r = rectOf({ ...c })
      zone.h = Math.max(zone.h, Math.round(r.y + r.h + EDGE - zone.y))
      zone.w = Math.max(zone.w, Math.round(r.x + r.w + EDGE - zone.x))
    }
  // Zones first, under the rest.
  return [...all].sort((a, b) => Number(b.card.type === 'zone') - Number(a.card.type === 'zone'))
}

/** The paper closest to a colour; none for white, grey and black. */
export function paperOf(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
  if (!(max - min > 0.08)) return ''
  const h =
    60 *
    (max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4)
  return h >= 18 && h < 70 ? 'yellow' : h >= 70 && h < 165 ? 'green' : h >= 165 && h < 262 ? 'blue' : 'pink'
}
