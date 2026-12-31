/** What a wall is made of. Every field is written and merged by itself; the server's half is `schema` in
 * internal/server/walls.go. Fields are only ever added. */
export type Kind = 'wall' | 'card' | 'line'
export type Value = string | number | boolean | string[] | null

export interface Wall {
  id: string
  title: string
  gone: boolean
}

export type CardType = 'note' | 'image' | 'palette' | 'link' | 'zone' | 'ink' | 'wall' | 'task'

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
  gone: boolean
  text: string
  /** The paper of a note: '', yellow, blue, green or pink. */
  color: string
  /** The hash of the picture's file. */
  picture: string
  /** What stands out in a picture, or a palette: #rrggbb. */
  colors: string[]
  url: string
  /** The wall a wall's card opens. */
  to: string
  /** A drawing, as an SVG path in a box of `size`. */
  path: string
  /** "big" for a headline; the box of a drawing, as "w h". */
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
  gone: boolean
}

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

const newWall = (id: string): Wall => ({ id, title: '', gone: false })
const newLine = (id: string): Line => ({ id, wall: '', a: '', b: '', text: '', gone: false })
const newCard = (id: string): Card => ({
  id,
  wall: '',
  type: 'note',
  x: 0,
  y: 0,
  w: 260,
  h: 0,
  z: 0,
  gone: false,
  text: '',
  color: '',
  picture: '',
  colors: [],
  url: '',
  to: '',
  path: '',
  size: '',
  task: '',
  done: false,
  due: '',
})

const TYPES: readonly string[] = ['note', 'image', 'palette', 'link', 'zone', 'ink', 'wall', 'task']
const isColor = (v: string) => /^#[0-9a-f]{6}$/.test(v)

/** The things of the walls, as some changes left them. */
export class State {
  walls = new Map<string, Wall>()
  cards = new Map<string, Card>()
  lines = new Map<string, Line>()
  private stamps = new Map<string, string>()

  /** Takes a change in, unless a later one holds, and says whether it did. A value of the wrong shape, from a newer
   * version of the app perhaps, is left out. */
  apply(c: Change): boolean {
    const key = `${c.entity} ${c.field}`
    const held = this.stamps.get(key)
    if (held !== undefined && held >= c.at) return false
    this.stamps.set(key, c.at)
    const map: Map<string, Wall | Card | Line> =
      c.kind === 'wall' ? this.walls : c.kind === 'card' ? this.cards : this.lines
    const make = c.kind === 'wall' ? newWall : c.kind === 'card' ? newCard : newLine
    const old = map.get(c.entity) ?? make(c.entity)
    const was = (old as unknown as Record<string, Value | undefined>)[c.field]
    if (was === undefined || c.field === 'id' || !fits(c.field, was, c.value)) {
      if (!map.has(c.entity)) map.set(c.entity, old)
      return true
    }
    // A new object each time: who holds the old one can tell that it changed.
    map.set(c.entity, { ...old, [c.field]: c.value } as Wall | Card | Line)
    return true
  }

  /** Gives changes that already hold a new stamp (Sync.restamp). */
  restamp(changes: Change[]) {
    for (const c of changes) this.stamps.set(`${c.entity} ${c.field}`, c.at)
  }

  at(entity: string, field: string): string | undefined {
    return this.stamps.get(`${entity} ${field}`)
  }

  /** The value a field has now. */
  value(kind: Kind, entity: string, field: string): Value | undefined {
    const map: Map<string, Wall | Card | Line> =
      kind === 'wall' ? this.walls : kind === 'card' ? this.cards : this.lines
    const thing = map.get(entity)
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
