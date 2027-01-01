import 'fake-indexeddb/auto'
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { Refusal, type API, type Page } from '../api'
import { matching } from '../find'
import { moments, stateAt } from '../history'
import { Clock, timeOf } from './clock'
import { DB } from './db'
import { State, type Change } from './model'
import { digest } from './sha256'
import { Store } from './store'
import { Sync } from './sync'

let names = 0
const device = async () => Store.open(await DB.open(`wall-${names++}`))

/** A server that keeps what it gets, in memory. */
function server() {
  const log: Change[] = []
  const sent: string[] = []
  const fake = {
    down: false,
    refuse: (_: Change): string | undefined => undefined,
    log,
    sent,
    status: async () => ({ version: '', setup: false, now: 5_000 }),
    changes: async (after: number, last = ''): Promise<Page> => {
      if (fake.down) throw new Refusal('offline')
      if (after && log[after - 1]?.id !== (last || log[after - 1]?.id || ' '))
        return { ...(await fake.changes(0)), again: true }
      return { changes: log.filter((c) => c.seq! > after).slice(0, 3), more: log.length - after > 3 }
    },
    send: async (changes: Change[]) => {
      if (fake.down) throw new Refusal('offline')
      for (const c of changes) {
        const code = fake.refuse(c)
        if (code) throw new Refusal(code)
      }
      for (const c of changes) if (!log.some((o) => o.id === c.id)) log.push({ ...c, seq: log.length + 1 })
      sent.push('changes')
    },
    sendPicture: async (hash: string) => void sent.push(hash),
    sendSmall: async () => {},
  }
  return fake
}
const connect = (store: Store, to: ReturnType<typeof server>) => new Sync(store, to as unknown as API)
const texts = (s: Store) => s.cardsOf('w').map((c) => c.text)

describe('the walls', () => {
  it('come pinned first, then the last worked on, with what was done on the walls in them', () => {
    const state = (at: number) => (entity: string, kind: Change['kind'], fields: object) =>
      Object.entries(fields).map(
        ([field, value]) =>
          ({
            id: `${entity}${field}${at}`,
            kind,
            entity,
            field,
            value,
            at: `${1e12 + at}-0000-x`,
            step: 's',
          }) as Change,
      )
    const store = new Store({} as DB, new Clock('x'))
    store.take([
      ...state(1)('old', 'wall', { title: 'Old' }),
      ...state(1)('inner', 'wall', { title: 'Inner' }),
      ...state(1)('door', 'card', { type: 'wall', wall: 'old', to: 'inner' }),
      ...state(5)('new', 'wall', { title: 'New' }),
      ...state(2)('last', 'wall', { title: 'Last' }),
    ])
    const order = (inner = false) =>
      store
        .recent(inner)
        .map((r) => r.wall.id)
        .join()
    expect(order()).toBe('new,last,old')
    store.take(state(9)('note', 'card', { wall: 'inner', text: 'x' }))
    expect(order()).toBe('old,new,last')
    expect(order(true)).toBe('old,inner,new,last')
    store.take(state(10)('last', 'wall', { pinned: true }))
    expect(order()).toBe('last,old,new')
    expect(store.recent()[0]!.at).toBe(1e12 + 2)
    expect(matching(['Kitchen table', 'Table', 'Stable'], 'tab', (n) => n)).toEqual(['Table', 'Kitchen table'])
  })
})

describe('a copy of a wall', () => {
  it('goes with an undo, with all that is on it, and comes back with a redo', async () => {
    const store = await device()
    let [wall, copy] = ['', '']
    store.edit((d) => {
      wall = d.add('wall', { title: 'Plan' })
      const [a, b] = [d.add('card', { wall, text: 'a' }), d.add('card', { wall, text: 'b' })]
      d.add('line', { wall, a, b })
    })
    store.edit((d) => (copy = store.copyWall(d, wall)))
    const there = () => [store.isOpen(copy), store.cardsOf(copy).length, store.linesOf(copy).length]
    expect(there()).toEqual([true, 2, 1])
    store.undo()
    expect(there()).toEqual([false, 0, 0])
    store.redo()
    expect(there()).toEqual([true, 2, 1])
  })
})

describe('beside the walls', () => {
  it('a card waits off its wall, with its lines and comments, and comes back to them', async () => {
    const store = await device()
    const ids: string[] = []
    store.edit((d) => {
      const wall = d.add('wall', { title: 'One' })
      const [a, b] = [d.add('card', { wall, text: 'a' }), d.add('card', { wall, text: 'b' })]
      d.add('line', { wall, a, b })
      d.add('comment', { wall, card: a, text: 'hm' })
      ids.push(wall, a)
    })
    const [wall, a] = ids as [string, string]
    const there = () => [store.cardsOf(wall), store.linesOf(wall), store.commentsOf(wall), store.asideOf(wall)]
    expect(there().map((l) => l.length)).toEqual([2, 1, 1, 0])
    store.edit((d) => d.card(a, { aside: true }))
    expect(there().map((l) => l.length)).toEqual([1, 0, 0, 1])
    store.undo()
    expect(there().map((l) => l.length)).toEqual([2, 1, 1, 0])
  })

  it('a template is not among the walls, nor is what is in it', async () => {
    const store = await device()
    let [wall, inner] = ['', '']
    store.edit((d) => {
      wall = d.add('wall', { title: 'Trip' })
      inner = d.add('wall', { title: 'Packing' })
      d.add('card', { wall, type: 'wall', to: inner })
    })
    store.edit((d) => d.wall(store.copyWall(d, wall), { template: true }))
    expect(store.templates().map((w) => w.title)).toEqual(['Trip'])
    expect(store.tops().map((w) => w.id)).toEqual([wall])
    expect(
      store
        .recent(true)
        .map((r) => r.wall.id)
        .sort(),
    ).toEqual([wall, inner].sort())
    let made = ''
    store.edit((d) => (made = store.copyWall(d, store.templates()[0]!.id)))
    expect(store.state.walls.get(made)?.template).toBe(false)
    expect(store.cardsOf(made)).toHaveLength(1)
  })
})

describe('the clock', () => {
  it('never gives a stamp twice, nor one before the last, even when the time goes back', () => {
    let now = 1000
    const c = new Clock('me', () => now)
    const stamps = [c.stamp(), c.stamp()]
    now = 500
    stamps.push(c.stamp())
    expect([...stamps].sort()).toEqual(stamps)
    expect(new Set(stamps).size).toBe(3)
  })
  it('is later than what it saw from another device', () => {
    const [ahead, behind] = [new Clock('b', () => 9000), new Clock('a', () => 1000)]
    const seen = ahead.stamp()
    behind.see(seen)
    expect(behind.stamp() > seen).toBe(true)
  })
  it('goes back to the server’s time when it ran ahead', () => {
    const c = new Clock('a', () => 90_000)
    c.stamp()
    c.correct(2000)
    expect(timeOf(c.stamp())).toBe(2000)
  })
})

describe('the state', () => {
  const change = (at: string, field: string, value: Change['value']): Change => ({
    id: at + field,
    kind: 'card',
    entity: 'c',
    field,
    value,
    at,
    step: 's',
  })
  it('is the same whatever order the changes come in', () => {
    const all = [change('1', 'text', 'a'), change('3', 'text', 'c'), change('2', 'text', 'b'), change('2', 'x', 4)]
    for (const order of [all, [...all].reverse()]) {
      const s = new State()
      for (const c of order) s.apply(c)
      expect(s.cards.get('c')).toMatchObject({ text: 'c', x: 4 })
    }
  })
  it('leaves out values of the wrong shape', () => {
    const s = new State()
    for (const c of [
      change('1', 'x', 'left'),
      change('1', 'type', 'video'),
      change('1', 'colors', ['red;']),
      change('1', 'new', 1),
    ])
      s.apply(c)
    expect(s.cards.get('c')).toMatchObject({ x: 0, type: 'note', colors: [] })
  })
})

describe('steps', () => {
  it('undoes and redoes what one step did', async () => {
    const s = await device()
    let id = ''
    s.edit((d) => (id = d.add('card', { wall: 'w', text: 'one' })))
    s.edit((d) => d.card(id, { text: 'two', x: 9 }))
    s.undo()
    expect(s.cardsOf('w')[0]).toMatchObject({ text: 'one', x: 0 })
    s.undo()
    expect(texts(s)).toEqual([])
    expect(s.canUndo).toBe(false)
    s.redo()
    s.redo()
    expect(s.cardsOf('w')[0]).toMatchObject({ text: 'two', x: 9 })
  })
  it('counts a new note and its first words as one', async () => {
    const s = await device()
    let id = ''
    s.edit((d) => (id = d.add('card', { wall: 'w', text: '' })))
    s.edit((d) => d.card(id, { text: 'words' }), true)
    s.undo()
    expect(texts(s)).toEqual([])
    s.redo()
    expect(texts(s)).toEqual(['words'])
  })
  it('forgets a note that was left empty', async () => {
    const s = await device()
    let id = ''
    s.edit((d) => (id = d.add('card', { wall: 'w' })))
    s.edit((d) => d.card(id, { gone: true }), true)
    expect(s.canUndo).toBe(false)
    await s.settled()
    expect(moments(await s.db.outbox(99))).toEqual([])
  })
  it('is there again when the app opens', async () => {
    const s = await device()
    s.edit((d) => d.add('card', { wall: 'w', text: 'kept' }))
    await s.settled()
    expect(texts(await Store.open(s.db))).toEqual(['kept'])
  })
  it('opens no wall that is in a deleted one, and none in a circle', async () => {
    const s = await device()
    let [a, b] = ['', '']
    s.edit((d) => {
      a = d.add('wall', { title: 'a' })
      b = d.add('wall', { title: 'b' })
      d.add('card', { type: 'wall', wall: a, to: b })
    })
    expect(s.trail(b)).toEqual([a, b])
    expect(s.tops().map((w) => w.title)).toEqual(['a'])
    s.edit((d) => d.wall(a, { gone: true }))
    expect(s.isOpen(b)).toBe(false)
    s.edit((d) => d.add('card', { type: 'wall', wall: b, to: a }))
    expect(s.trail(b)).toEqual([a, b])
  })
})

describe('sync', () => {
  it('brings two devices to the same walls after both changed one card without a network', async () => {
    const at = server()
    const [a, b] = [await device(), await device()]
    const [sa, sb] = [connect(a, at), connect(b, at)]
    let id = ''
    a.edit((d) => (id = d.add('card', { wall: 'w', text: 'start' })))
    await sa.run()
    await sb.run()
    at.down = true
    a.edit((d) => d.card(id, { text: 'from a' }))
    b.edit((d) => d.card(id, { x: 50 }))
    await sa.run()
    expect(sa.state).toBe('offline')
    at.down = false
    for (const s of [sa, sb, sa]) await s.run()
    for (const s of [a, b]) expect(s.cardsOf('w')).toMatchObject([{ text: 'from a', x: 50 }])
    expect(sa.state).toBe('saved')
    expect(await a.db.outbox(9)).toEqual([])
    sa.stop()
    sb.stop()
  })
  it('sends the rest when the server cannot read one change', async () => {
    const at = server()
    const a = await device()
    at.refuse = (c) => (c.value === 'bad' ? 'unclear' : undefined)
    for (const text of ['good', 'bad', 'fine']) a.edit((d) => d.add('card', { wall: 'w', text }))
    await connect(a, at).run()
    expect(at.log.filter((c) => c.field === 'text').map((c) => c.value)).toEqual(['good', 'fine'])
    expect(await a.db.outbox(9)).toEqual([])
  })
  it('keeps what a full link does not take, and still hears the others', async () => {
    const at = server()
    const [a, b] = [await device(), await device()]
    b.edit((d) => d.add('card', { wall: 'w', text: 'theirs' }))
    await connect(b, at).run()
    at.refuse = () => 'full'
    a.edit((d) => d.add('card', { wall: 'w', text: 'mine' }))
    const s = connect(a, at)
    await s.run()
    expect(s.state).toBe('full')
    expect(texts(a).sort()).toEqual(['mine', 'theirs'])
    expect((await a.db.outbox(9)).length).toBeGreaterThan(0)
  })
  it('stamps its changes again when its clock runs ahead', async () => {
    const at = server()
    const a = await device()
    at.refuse = (c) => (timeOf(c.at) > 6_000 ? 'clock' : undefined)
    a.edit((d) => d.add('card', { wall: 'w', text: 'early' }))
    await connect(a, at).run()
    expect(at.log.find((c) => c.field === 'text')?.value).toBe('early')
    a.edit((d) => d.card(a.cardsOf('w')[0]!.id, { text: 'later' }))
    expect(texts(a)).toEqual(['later'])
  })
  it('sends pictures before the cards that show them', async () => {
    const at = server()
    const a = await device()
    await a.db.addPicture({ hash: 'h', file: new Blob(), small: new Blob() })
    a.edit((d) => d.add('card', { wall: 'w', picture: 'h' }))
    const s = connect(a, at)
    s.onPicture = vi.fn()
    await s.run()
    expect(at.sent).toEqual(['h', 'changes'])
    expect(s.onPicture).toHaveBeenCalledWith('h')
  })
  it('keeps a picture the server has no room for, and sends the words', async () => {
    const at = server()
    const a = await device()
    const full = async () => {
      throw new Refusal('no_room')
    }
    const s = connect(a, Object.assign({ ...at }, { sendPicture: full }) as typeof at)
    await a.db.addPicture({ hash: 'h', file: new Blob(), small: new Blob() })
    a.edit((d) => d.add('card', { wall: 'w', picture: 'h' }))
    await s.run()
    expect(s.state).toBe('no room')
    expect(at.sent).toEqual(['changes'])
    expect(await a.db.pictures()).toHaveLength(1)
    s.api.sendPicture = at.sendPicture as unknown as API['sendPicture']
    s.roomier()
    await s.run()
    expect(at.sent).toContain('h')
    expect(s.state).toBe('saved')
    s.stop()
  })
  it('sends a picture again that was refused while room was made', async () => {
    const at = server()
    const a = await device()
    let first = true
    const s = connect(a, at)
    s.api.sendPicture = (async (hash: string) => {
      if (!first) return void at.sent.push(hash)
      first = false
      s.roomier()
      throw new Refusal('no_room')
    }) as unknown as API['sendPicture']
    await a.db.addPicture({ hash: 'h', file: new Blob(), small: new Blob() })
    await s.run()
    expect(at.sent).toContain('h')
    expect(s.state).toBe('saved')
    s.stop()
  })
  it('keeps what waits when the person was signed out', async () => {
    const at = server()
    const a = await device()
    at.refuse = () => 'signed_out'
    a.edit((d) => d.add('card', { wall: 'w' }))
    const s = connect(a, at)
    await s.run()
    expect(s.state).toBe('signed out')
    expect((await a.db.outbox(99)).length).toBeGreaterThan(0)
  })
  it('forgets what a guest does not see any more, but not what still waits to be sent', async () => {
    const at = server()
    const [a, b] = [await device(), await device()]
    let id = ''
    a.edit((d) => (id = d.add('card', { wall: 'w', text: 'moved away' })))
    await connect(a, at).run()
    const s = connect(b, at)
    await s.run()
    expect(texts(b)).toEqual(['moved away'])
    b.edit((d) => d.add('card', { wall: 'w', text: 'mine' }))
    await b.settled()
    await b.keepOnly([])
    expect(texts(b)).toEqual(['mine'])
    expect(b.state.value('card', id, 'text')).toBeUndefined()
    expect(texts(await Store.open(b.db))).toEqual(['mine'])
  })
})

it('shows a wall as it was after each step, in the order things were made', async () => {
  const a = await device()
  let id = ''
  a.edit((d) => (id = d.add('card', { wall: 'w', text: 'one' })))
  a.edit((d) => d.card(id, { text: 'two' }))
  await a.settled()
  const all = moments((await a.db.outbox(99)).reverse())
  expect(all.map((_, n) => stateAt(all, n).cards.get(id)?.text)).toEqual(['one', 'two'])
})

it('makes the same fingerprint as everyone else', () => {
  for (const n of [0, 3, 55, 56, 64, 1000]) {
    const bytes = new Uint8Array(n).map((_, i) => i * 7)
    expect(Buffer.from(digest(bytes)).toString('hex')).toBe(createHash('sha256').update(bytes).digest('hex'))
  }
})

describe('what is not lost', () => {
  const add = (s: Store, text: string) => s.edit((d) => d.add('card', { wall: 'w', text }))

  it('is there after the page went before the database had it', async () => {
    const db = await DB.open(`wall-${names++}`)
    const s = await Store.open(db)
    const words = { text: 'typed' }
    s.leaving.add(() => add(s, words.text))
    vi.spyOn(db, 'keep').mockReturnValue(new Promise(() => {})) // never done
    add(s, 'moved')
    await vi.waitFor(() => expect(db.keep).toHaveBeenCalled())
    s.leave()
    await new Promise((ok) => setTimeout(ok))
    vi.restoreAllMocks()
    const next = await Store.open(db)
    expect(texts(next).sort()).toEqual(['moved', 'typed'])
    expect(await db.outbox(100)).toHaveLength(6)
    expect(Object.keys(localStorage)).toEqual([])
  })
  it('goes with the person who signs out', async () => {
    const db = await DB.open(`wall-${names++}`)
    const s = await Store.open(db)
    vi.spyOn(db, 'keep').mockReturnValue(new Promise(() => {}))
    add(s, 'mine')
    await vi.waitFor(() => expect(db.keep).toHaveBeenCalled())
    s.leave()
    vi.restoreAllMocks()
    await db.clear()
    expect(texts(await Store.open(db))).toEqual([])
  })
  it('goes straight to the server when the device has no room', async () => {
    const [s, to] = [await device(), server()]
    vi.spyOn(s.db, 'keep').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
    add(s, 'no room')
    await s.settled()
    expect(s.broken).toBe(true)
    await connect(s, to)
      .run()
      .catch(() => {})
    expect(to.log.map((c) => c.value)).toContain('no room')
    expect(s.broken).toBe(false)
    vi.restoreAllMocks()
  })
  it('comes back to a server that went back to a backup', async () => {
    const [a, b, to] = [await device(), await device(), server()]
    const [one, two] = [connect(a, to), connect(b, to)]
    add(a, 'before')
    await one.run()
    const backup = to.log.slice()
    add(a, 'after')
    await one.run()
    await two.run()
    to.log.splice(0, Infinity, ...backup)
    // So much was written since that the places in the log are taken again.
    const c = await device()
    add(c, 'new')
    add(c, 'newer')
    await connect(c, to).run()
    await two.run()
    await one.run()
    await two.run()
    for (const s of [a, b]) expect(texts(s).sort()).toEqual(['after', 'before', 'new', 'newer'])
    expect(new Set(to.log.map((o) => o.value))).toEqual(new Set(['w', 'before', 'after', 'new', 'newer', false]))
  })
  it('finds the one change the server does not take in a few tries', async () => {
    const [s, to] = [await device(), server()]
    for (let i = 0; i < 100; i++) add(s, `n${i}`)
    let asked = 0
    to.refuse = (c) => (c.value === 'n70' ? 'not_yours' : undefined)
    const send = to.send
    to.send = async (list) => (asked++, send(list))
    await connect(s, to).run()
    expect(to.log).toHaveLength(299)
    expect(asked).toBeLessThan(40)
  })
})
