/** What a wall is made of. Every field is written and merged by itself; the server's half is `schema` in
 * internal/server/walls.go. Fields are only ever added. */
export type Kind = 'wall' | 'card' | 'line' | 'comment'
export type Value = string | number | boolean | string[] | null

export interface Wall {
  id: string
  title: string
  /** Kept before the others. */
  pinned: boolean
  /** Its symbol and its colour, by the names in ui/badge.ts; '' for those it has by itself. */
  icon: string
  color: string
  /** To begin others from: it is not among the walls one works on. */
  template: boolean
  gone: boolean
}

export type CardType = 'note' | 'image' | 'palette' | 'link' | 'zone' | 'ink' | 'wall' | 'task' | 'file' | 'table'

export interface Card {
  id: string
  wall: string
  type: CardType
  x: number
  y: number
  w: number
  /** 0 for a card as tall as its text. */
  h: number
  z: number
  /** Stays where it is, and as it is. */
  locked: boolean
  /** Beside its wall, with no place on it yet. */
  aside: boolean
  gone: boolean
  text: string
  /** The paper of a note: '', yellow, blue, green or pink. The colour of a drawing: board/ink.ts. */
  color: string
  /** The hash of the picture's file. */
  picture: string
  /** The hash of the picture as it was before it was made light, where the owner keeps those: to download. `size` is its. */
  original: string
  /** What stands out in a picture, or a palette: #rrggbb. */
  colors: string[]
  /** The part of the picture that shows, as "x y w h" in parts of the whole, or '' for all of it. `h` is as tall as it. */
  crop: string
  /** The words under a picture. */
  caption: string
  url: string
  /** The wall a wall's card opens. */
  to: string
  /** A drawing, as an SVG path in a box of `size`. */
  path: string
  /** What a drawing was made with: '', fine, broad or marker. */
  stroke: string
  /** The hash of a file that is not a picture. `text` is its name, and `picture` one of its pictures, if there is one. */
  file: string
  /** "big" for a headline; the box of a drawing, as "w h"; the bytes and the kind of a file or an original, as "2400000 pdf". */
  size: string
  /** A task in OpenTodo, by its id there: '' until the server has made it. Its words are the title. */
  task: string
  done: boolean
  /** Its day, as 2027-01-31, or ''. OpenTodo decides it. */
  due: string
}

export interface Line {
  id: string
  wall: string
  a: string
  b: string
  text: string
  /** A colour of the pens, '' for the one lines have. */
  color: string
  /** 'dashed', or '' for a whole line. */
  style: string
  /** Where its arrows are: '' at the end, 'both', or 'none'. */
  ends: string
  gone: boolean
}

/** What someone said about a card. */
export interface Comment {
  id: string
  wall: string
  card: string
  text: string
  /** Who said it, as they called themselves, and when, in milliseconds. */
  by: string
  when: number
  /** Whether they came with a link; only the server says so. */
  guest: boolean
  /** Settled: nobody waits for an answer. */
  done: boolean
  gone: boolean
}

type Thing = Wall | Card | Line | Comment

export interface Change {
  seq?: number
  id: string
  kind: Kind
  entity: string
  field: string
  value: Value
  at: string
  step: string
}

const newWall = (id: string): Wall => ({
  id,
  title: '',
  pinned: false,
  icon: '',
  color: '',
  template: false,
  gone: false,
})
const newLine = (id: string): Line => ({
  id,
  wall: '',
  a: '',
  b: '',
  text: '',
  color: '',
  style: '',
  ends: '',
  gone: false,
})
const newComment = (id: string): Comment => ({
  id,
  wall: '',
  card: '',
  text: '',
  by: '',
  when: 0,
  guest: false,
  done: false,
  gone: false,
})
export const newCard = (id: string): Card => ({
  id,
  wall: '',
  type: 'note',
  x: 0,
  y: 0,
  w: 260,
  h: 0,
  z: 0,
  locked: false,
  aside: false,
  gone: false,
  text: '',
  color: '',
  picture: '',
  original: '',
  colors: [],
  crop: '',
  caption: '',
  url: '',
  to: '',
  path: '',
  stroke: '',
  size: '',
  task: '',
  done: false,
  due: '',
  file: '',
})

const TYPES: readonly string[] = ['note', 'image', 'palette', 'link', 'zone', 'ink', 'wall', 'task', 'file', 'table']
const isColor = (v: string) => /^#[0-9a-f]{6}$/.test(v)

/** The things of the walls, as some changes left them. */
export class State {
  walls = new Map<string, Wall>()
  cards = new Map<string, Card>()
  lines = new Map<string, Line>()
  comments = new Map<string, Comment>()
  private stamps = new Map<string, string>()

  /** Takes a change in, unless a later one holds, and says whether it did. A value of the wrong shape, from a newer
   * version of the app perhaps, is left out. */
  apply(c: Change): boolean {
    const key = `${c.entity} ${c.field}`
    const held = this.stamps.get(key)
    if (held !== undefined && held >= c.at) return false
    this.stamps.set(key, c.at)
    const map = this.of(c.kind)
    const make = { wall: newWall, card: newCard, line: newLine, comment: newComment }[c.kind]
    // A kind of thing from a newer version of the app
    if (!map || !make) return false
    const old = map.get(c.entity) ?? make(c.entity)
    const was = (old as unknown as Record<string, Value | undefined>)[c.field]
    if (was === undefined || c.field === 'id' || !fits(c.field, was, c.value)) {
      if (!map.has(c.entity)) map.set(c.entity, old)
      return true
    }
    // A new object each time: who holds the old one can tell that it changed.
    map.set(c.entity, { ...old, [c.field]: c.value } as Thing)
    return true
  }

  private of(kind: Kind): Map<string, Thing> {
    return { wall: this.walls, card: this.cards, line: this.lines, comment: this.comments }[kind]
  }

  /** Forgets the things that are not among these, and says which they were. */
  keepOnly(ids: Set<string>): string[] {
    const left = new Set<string>()
    for (const map of [this.walls, this.cards, this.lines, this.comments])
      for (const id of map.keys())
        if (!ids.has(id)) {
          map.delete(id)
          left.add(id)
        }
    for (const key of this.stamps.keys()) if (left.has(key.split(' ')[0]!)) this.stamps.delete(key)
    return [...left]
  }

  /** Gives changes that already hold a new stamp (Sync.restamp). */
  restamp(changes: Change[]) {
    for (const c of changes) this.stamps.set(`${c.entity} ${c.field}`, c.at)
  }

  /** When each thing was last changed: the stamp. To pin a wall is no work on it. */
  latest(): Map<string, string> {
    const latest = new Map<string, string>()
    for (const [key, at] of this.stamps) {
      const space = key.indexOf(' ')
      const id = key.slice(0, space)
      if (at > (latest.get(id) ?? '') && key.slice(space) !== ' pinned') latest.set(id, at)
    }
    return latest
  }

  at(entity: string, field: string): string | undefined {
    return this.stamps.get(`${entity} ${field}`)
  }

  /** The value a field has now. */
  value(kind: Kind, entity: string, field: string): Value | undefined {
    const thing = this.of(kind).get(entity)
    return thing && (thing as unknown as Record<string, Value>)[field]
  }
}

function fits(field: string, was: Value, value: Value): boolean {
  if (field === 'type') return typeof value === 'string' && TYPES.includes(value)
  if (field === 'colors') return Array.isArray(value) && value.every((v) => typeof v === 'string' && isColor(v))
  if (field === 'w') return typeof value === 'number' && value > 0
  if (typeof was === 'number') return typeof value === 'number' && Number.isFinite(value)
  return typeof value === typeof was
}
