import { Clock, newID, timeOf } from './clock'
import { LEFT, leftBy, type DB } from './db'
import {
  newCard,
  State,
  type Card,
  type Change,
  type Kind,
  type Comment,
  type Line,
  type Value,
  type Wall,
} from './model'

type Write = { kind: Kind; entity: string; field: string; value: Value }
type Fields<T> = Partial<Omit<T, 'id'>>

/** One thing a person did: what it wrote, and what was there before. */
interface Step {
  id: string
  after: Write[]
  before: Write[]
}

/** Collects what one step writes. */
export class Draft {
  readonly writes: Write[] = []
  add(kind: 'card', fields: Fields<Card>): string
  add(kind: 'line', fields: Fields<Line>): string
  add(kind: 'wall', fields: Fields<Wall>): string
  add(kind: 'comment', fields: Fields<Comment>): string
  add(kind: Kind, fields: object): string {
    const id = newID()
    this.write(kind, id, fields)
    return id
  }
  card(id: string, fields: Fields<Card>) {
    this.write('card', id, fields)
  }
  line(id: string, fields: Fields<Line>) {
    this.write('line', id, fields)
  }
  wall(id: string, fields: Fields<Wall>) {
    this.write('wall', id, fields)
  }
  comment(id: string, fields: Fields<Comment>) {
    this.write('comment', id, fields)
  }
  private write(kind: Kind, entity: string, fields: object) {
    for (const [field, value] of Object.entries(fields))
      this.writes.push({ kind, entity, field, value: value as Value })
  }
}

/** The walls, as this device knows them. Every write is a step: applied at once, kept on the device, sent when there is a
 * network, and undone as one. */
export class Store {
  readonly state = new State()
  /** Goes up with every change; React and the board watch it. */
  version = 0
  /** Told after this device wrote something. */
  onWrite: () => void = () => {}
  /** Adds to a step what follows from it: the places of what is in a column (board/columns.ts). */
  settle: (d: Draft) => void = () => {}
  blank = newCard
  private listeners = new Set<() => void>()
  private undos: Step[] = []
  private redos: Step[] = []
  private saving: Promise<unknown> = Promise.resolve()
  /** What was done here and the device does not keep yet: for a moment, or for as long as it cannot. */
  unkept: Change[] = []
  /** Set while the device cannot keep a change: its storage is full, or closed. */
  broken = false
  private retry: ReturnType<typeof setTimeout> | undefined
  /** Asked for what is being written, before the page goes. */
  readonly leaving = new Set<() => void>()

  constructor(
    readonly db: DB,
    readonly clock: Clock,
  ) {
    this.left = `${db.name}${LEFT}${newID()}`
  }

  static async open(db: DB): Promise<Store> {
    // Each window has a clock of its own: two of one device never give the same stamp.
    const store = new Store(db, new Clock(newID()))
    store.take(await db.held())
    // Another window may have written over what one did and has not sent.
    store.take(await db.outbox(1_000_000))
    for (const [name, changes] of leftBy(db.name)) {
      store.take(changes)
      await db.keep(changes, true, store.holds)
      localStorage.removeItem(name)
    }
    return store
  }

  /** The page may be gone in a moment, and with it what the database is still writing: that is left where writing takes no
   * time, for the next one that opens. */
  leave = () => {
    for (const write of this.leaving) write()
    if (!this.unkept.length) return
    try {
      localStorage.setItem(this.left, JSON.stringify(this.unkept))
    } catch {
      // No room there either
    }
  }
  private readonly left: string

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getVersion = () => this.version

  tell() {
    this.version++
    for (const l of this.listeners) l()
  }

  /** Whether a change is the latest of its field. */
  holds = (c: Change) => this.state.at(c.entity, c.field) === c.at

  /** Takes in changes from elsewhere. */
  take(changes: Change[]) {
    let news = false
    for (const c of changes) {
      this.clock.see(c.at)
      news = this.state.apply(c) || news
    }
    if (news) this.tell()
  }

  /** Only these are in sight any more, for a guest: the rest is forgotten, but for what still waits to be sent. */
  async keepOnly(ids: string[]) {
    await this.settled()
    const waiting = (await this.db.outbox(1_000_000)).map((c) => c.entity)
    const left = this.state.keepOnly(new Set([...ids, ...waiting]))
    if (!left.length) return
    await this.db.forget(left)
    this.tell()
  }

  /** Does one step. Fields that would not change are left out; a step that changes nothing is none. With `join` it is
   * part of the last step: a note and its first words are written, and undone, as one. */
  edit(make: (d: Draft) => void, join = false) {
    const draft = new Draft()
    make(draft)
    this.settle(draft)
    const last = new Map<string, Write>()
    for (const w of draft.writes) last.set(`${w.entity} ${w.field}`, w)
    const after = [...last.values()].filter((w) => !same(this.state.value(w.kind, w.entity, w.field), w.value))
    if (!after.length) return
    const before = after.map((w) => {
      // What did not exist before is gone after an undo; its other fields stay, for a redo.
      const was = this.state.value(w.kind, w.entity, w.field)
      return { ...w, value: was ?? (w.field === 'gone' || w.value) }
    })
    for (const w of after)
      if (
        this.state.value(w.kind, w.entity, 'gone') === undefined &&
        !before.some((b) => b.entity === w.entity && b.field === 'gone')
      ) {
        before.push({ ...w, field: 'gone', value: true })
        after.push({ ...w, field: 'gone', value: false })
      }
    this.redos = []
    const open = join ? this.undos.pop() : undefined
    const step = open ? joined(open, before, after) : { id: newID(), before, after }
    // A card made and taken away in one step leaves nothing to undo.
    if (!open || !isNothing(step)) this.undos.push(step)
    if (this.undos.length > 200) this.undos.shift()
    this.write(after, step.id)
  }

  get canUndo() {
    return this.undos.length > 0
  }
  get canRedo() {
    return this.redos.length > 0
  }

  undo() {
    const step = this.undos.pop()
    if (!step) return
    this.redos.push(step)
    this.write(step.before)
  }

  redo() {
    const step = this.redos.pop()
    if (!step) return
    this.undos.push(step)
    this.write(step.after)
  }

  private write(writes: Write[], step = newID()) {
    const changes = writes.map((w): Change => ({ ...w, id: newID(), at: this.clock.stamp(), step }))
    for (const c of changes) this.state.apply(c)
    this.tell()
    this.unkept.push(...changes)
    this.keep()
  }

  private keep() {
    clearTimeout(this.retry)
    this.saving = this.saving.then(async () => {
      const now = [...this.unkept]
      if (!now.length) return
      const was = this.broken
      try {
        await this.db.keep(now, true, this.holds)
        this.kept(now)
      } catch {
        this.broken = true
        this.retry = setTimeout(() => this.keep(), 10_000)
      }
      if (was !== this.broken) this.tell()
      this.onWrite()
    })
  }

  /** These changes are safe: on the device, or with the server when the device has no room (Sync). */
  kept(changes: Change[]) {
    const ids = new Set(changes.map((c) => c.id))
    this.unkept = this.unkept.filter((c) => !ids.has(c.id))
    if (this.unkept.length) return
    this.broken = false
    try {
      localStorage.removeItem(this.left)
    } catch {
      // Then nothing was left there.
    }
  }

  /** Resolves once everything done so far is kept on the device. */
  settled(): Promise<unknown> {
    return this.saving
  }

  /** What a card like this one is made with: what it says, without what a card has anyway. */
  like({ id: _, gone: _gone, locked: _locked, ...c }: Card): Partial<Card> {
    const plain = newCard('') as unknown as Record<string, Value>
    const always = ['type', 'x', 'y', 'w', 'h', 'z']
    return Object.fromEntries(Object.entries(c).filter(([k, v]) => always.includes(k) || !same(plain[k], v)))
  }

  /** What a line like this one is made with, but for where it goes. */
  likeLine({ text, color, style, ends }: Line): Partial<Line> {
    return { text, ...(color && { color }), ...(style && { style }), ...(ends && { ends }) }
  }

  /** A copy of a wall with all that is on it, the walls in it too; what was said about it stays with the first. */
  copyWall(d: Draft, wall: string, title = this.state.walls.get(wall)?.title ?? '', seen: string[] = []): string {
    const { icon = '', color = '' } = this.state.walls.get(wall) ?? {}
    const copy = d.add('wall', { title, ...(icon && { icon }), ...(color && { color }) })
    this.copyOnto(d, wall, copy, seen)
    return copy
  }

  /** What is on a wall, on another one too. */
  copyOnto(d: Draft, wall: string, copy: string, seen: string[] = []) {
    const now = new Map<string, string>()
    for (const c of this.cardsOf(wall)) {
      if (c.type === 'wall' && (seen.includes(c.to) || c.to === wall)) continue
      const to = c.type === 'wall' ? this.copyWall(d, c.to, undefined, [...seen, wall]) : c.to
      now.set(c.id, d.add('card', { ...this.like(c), wall: copy, ...(to && { to }) }))
    }
    for (const l of this.linesOf(wall)) {
      const [a, b] = [now.get(l.a), now.get(l.b)]
      if (a && b) d.add('line', { ...this.likeLine(l), wall: copy, a, b })
    }
  }

  // What is on the walls

  /** The card that opens a wall from another, if there is one that is not gone. */
  door(wall: string): Card | undefined {
    return this.doors().get(wall)
  }

  private doorsAt = -1
  private doorsNow = new Map<string, Card>()
  private doors() {
    if (this.doorsAt !== this.version) {
      this.doorsAt = this.version
      this.doorsNow = new Map()
      for (const c of this.state.cards.values()) if (c.type === 'wall' && c.to && !c.gone) this.doorsNow.set(c.to, c)
    }
    return this.doorsNow
  }

  /** The walls from the outermost to this one. */
  trail(wall: string): string[] {
    const trail = [wall]
    for (let up = this.door(wall)?.wall; up && !trail.includes(up); up = this.door(up)?.wall) trail.unshift(up)
    return trail
  }

  /** Whether a wall can be opened: it is there, and so are the walls it is in. */
  isOpen(wall: string): boolean {
    return this.trail(wall).every((id) => this.state.walls.get(id)?.gone === false)
  }

  /** Whether a wall is a template, or is in one. */
  isOfTemplate(wall: string): boolean {
    return !!this.state.walls.get(this.trail(wall)[0]!)?.template
  }

  /** The templates the owner made, the oldest first. */
  templates(): Wall[] {
    return [...this.state.walls.values()].filter((w) => !w.gone && w.template).sort(byAge(this.state))
  }

  /** The walls in no other wall: the pinned ones, then the oldest first. */
  tops(): Wall[] {
    const older = byAge(this.state)
    return [...this.state.walls.values()]
      .filter((w) => !w.gone && !w.template && !this.door(w.id))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || older(a, b))
  }

  private recentAt = -1
  private worked = new Map<string, number>()
  /** The walls in no other wall, or with `inner` all that can be opened: the pinned ones, then the last ones worked on,
   * each with when that was. Work on a wall is work on the walls around it. */
  recent(inner = false): { wall: Wall; at: number }[] {
    if (this.recentAt !== this.version) {
      this.recentAt = this.version
      this.worked = new Map()
      const { cards, lines, walls } = this.state
      for (const [id, stamp] of this.state.latest()) {
        const on = walls.has(id) ? id : (cards.get(id) ?? lines.get(id))?.wall
        if (on) this.worked.set(on, Math.max(this.worked.get(on) ?? 0, timeOf(stamp)))
      }
      for (const [id, at] of [...this.worked])
        for (const up of this.trail(id)) this.worked.set(up, Math.max(this.worked.get(up) ?? 0, at))
    }
    const all = inner
      ? [...this.state.walls.values()].filter((w) => this.isOpen(w.id) && !this.isOfTemplate(w.id))
      : this.tops()
    return all
      .map((wall) => ({ wall, at: this.worked.get(wall.id) ?? 0 }))
      .sort((a, b) => Number(b.wall.pinned) - Number(a.wall.pinned) || b.at - a.at)
  }

  /** When a wall, or one in it, was last worked on. */
  workedOn(wall: string): number {
    this.recent()
    return this.worked.get(wall) ?? 0
  }

  /** The walls that were deleted, the last one first. */
  deleted(): Wall[] {
    const at = (w: Wall) => this.state.at(w.id, 'gone') ?? ''
    return [...this.state.walls.values()]
      .filter((w) => w.gone && w.title !== '' && !this.door(w.id))
      .sort((a, b) => (at(a) < at(b) ? 1 : -1))
  }

  cardsOf(wall: string): Card[] {
    return this.on().cards.get(wall) ?? []
  }
  linesOf(wall: string): Line[] {
    return this.on().lines.get(wall) ?? []
  }

  /** What waits beside a wall, the last put there first. */
  asideOf(wall: string): Card[] {
    return this.on().aside.get(wall) ?? []
  }

  /** What was said about the cards of a wall that are there, the oldest first. */
  commentsOf(wall: string): Comment[] {
    return this.on().comments.get(wall) ?? []
  }

  private onAt = -1
  private onNow = {
    cards: new Map<string, Card[]>(),
    aside: new Map<string, Card[]>(),
    lines: new Map<string, Line[]>(),
    comments: new Map<string, Comment[]>(),
  }
  private on() {
    if (this.onAt !== this.version) {
      this.onAt = this.version
      this.onNow = byWall(this.state)
    }
    return this.onNow
  }
}

const isOff = (c?: Card) => !!c && (c.gone || c.aside)

/** The cards and lines of each wall that are not gone, the cards from the bottom to the top. */
export function byWall(state: State) {
  const cards = new Map<string, Card[]>()
  const aside = new Map<string, Card[]>()
  const lines = new Map<string, Line[]>()
  const comments = new Map<string, Comment[]>()
  const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
    const list = map.get(key)
    if (list) list.push(value)
    else map.set(key, [value])
  }
  for (const c of state.cards.values()) if (!c.gone) push(c.aside ? aside : cards, c.wall, c)
  const since = (c: Card) => state.at(c.id, 'aside') ?? ''
  for (const list of aside.values()) list.sort((a, b) => (since(a) < since(b) ? 1 : -1))
  for (const list of cards.values())
    list.sort((a, b) => Number(b.type === 'zone') - Number(a.type === 'zone') || a.z - b.z || (a.id < b.id ? -1 : 1))
  for (const l of state.lines.values())
    if (!l.gone && !isOff(state.cards.get(l.a)) && !isOff(state.cards.get(l.b))) push(lines, l.wall, l)
  for (const c of state.comments.values()) {
    const card = state.cards.get(c.card)
    if (!c.gone && c.text && card && !isOff(card)) push(comments, card.wall, c)
  }
  for (const list of comments.values()) list.sort((a, b) => a.when - b.when)
  return { cards, aside, lines, comments }
}

const byAge = (state: State) => (a: Wall, b: Wall) => {
  const [x, y] = [state.at(a.id, 'gone') ?? '', state.at(b.id, 'gone') ?? '']
  return x < y ? -1 : x > y ? 1 : 0
}

const same = (a: Value | undefined, b: Value) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.join() === b.join())

function joined(step: Step, before: Write[], after: Write[]): Step {
  const same = (a: Write) => (b: Write) => a.entity === b.entity && a.field === b.field
  return {
    id: step.id,
    before: [...step.before, ...before.filter((w) => !step.before.some(same(w)))],
    after: [...step.after.filter((w) => !after.some(same(w))), ...after],
  }
}

const isNothing = (s: Step) =>
  s.after.every((w) => {
    const gone = (list: Write[]) => list.some((o) => o.entity === w.entity && o.field === 'gone' && o.value === true)
    return gone(s.before) && gone(s.after)
  })
