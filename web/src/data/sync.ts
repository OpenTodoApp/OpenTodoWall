import { Refusal, type API, type Onlooker } from '../api'
import { newID } from './clock'
import type { Change } from './model'
import type { Store } from './store'

export type SyncState = 'saved' | 'saving' | 'offline' | 'signed out' | 'full' | 'no room'

const BATCH = 400
const BYTES = 2 << 20
/** How long a file waits that the server had no room for. */
const ROOM_AGAIN = 5 * 60_000

/** Sends what this device did and takes in what others did, whenever there is a network. */
export class Sync {
  state: SyncState = 'saving'
  /** Told when the state changes. */
  onState: () => void = () => {}
  /** Told that the server does not take a picture or a file. */
  onLost: (hash: string) => void = () => {}
  /** Told that a picture reached the server. */
  onPicture: (hash: string) => void = () => {}
  /** Told who else is here, and when the server listens to where this window is. */
  onPeople: (people: Onlooker[]) => void = () => {}
  onHeard: () => void = () => {}
  /** This window, among those of everyone who is here. */
  readonly window = newID()
  private seq = 0
  /** The change `seq` is the place of: the server tells by it whether it still has what this device saw. */
  private last = ''
  private running: Promise<void> | null = null
  private again = false
  private retry: ReturnType<typeof setTimeout> | undefined
  private wait = 2000
  private news: EventSource | undefined
  private stopped = false

  constructor(
    private readonly store: Store,
    readonly api: API,
    private readonly name = '',
  ) {}

  async start() {
    this.seq = (await this.store.db.about<number>('seq')) ?? 0
    this.last = (await this.store.db.about<string>('last')) ?? ''
    this.store.onWrite = () => void this.run()
    addEventListener('online', this.wake)
    addEventListener('pagehide', this.store.leave)
    document.addEventListener('visibilitychange', this.wake)
    this.listen()
    await this.run()
  }

  stop() {
    this.stopped = true
    this.store.onWrite = () => {}
    clearTimeout(this.retry)
    this.news?.close()
    removeEventListener('online', this.wake)
    removeEventListener('pagehide', this.store.leave)
    document.removeEventListener('visibilitychange', this.wake)
  }

  private wake = () => {
    if (document.visibilityState === 'visible') void this.run()
    else this.store.leave() // a phone closes apps in the background without another word
  }

  private listen() {
    if (typeof EventSource === 'undefined') return
    this.news = new EventSource(`${this.api.base}/news?${new URLSearchParams({ me: this.window, name: this.name })}`)
    this.news.onmessage = () => void this.run()
    this.news.addEventListener('people', (e) => this.onPeople(JSON.parse(e.data as string) as Onlooker[]))
    // The browser reconnects by itself; what happened meanwhile is asked for then. An answer that is not the news
    // (signed out, a proxy's page) closes it for good, so it is opened again later.
    let closed = false
    this.news.onopen = () => {
      if (closed) void this.run()
      closed = false
      this.onHeard()
    }
    this.news.onerror = () => {
      closed = true
      this.onPeople([])
      if (this.news?.readyState === EventSource.CLOSED && !this.stopped && this.state !== 'signed out')
        setTimeout(() => !this.stopped && this.listen(), 30_000)
    }
  }

  private set(state: SyncState) {
    if (this.state === state) return
    this.state = state
    this.onState()
  }

  /** One exchange at a time; one asked for meanwhile follows it. */
  run(): Promise<void> {
    this.again = true
    return (this.running ??= this.loop())
  }

  private async loop() {
    clearTimeout(this.retry)
    try {
      while (this.again && !this.stopped) {
        this.again = false
        await this.store.settled()
        await this.push()
        await this.pull()
      }
      // Before anything else may run: one asked for from here on starts a new exchange.
      this.running = null
      this.wait = 2000
      if (this.noRoom) this.retry = setTimeout(() => void this.run(), ROOM_AGAIN)
      this.set(this.full ? 'full' : this.noRoom ? 'no room' : 'saved')
    } catch (e) {
      this.running = null
      if (this.stopped) return
      if (e instanceof Refusal && ['signed_out', 'no_link'].includes(e.code)) return this.set('signed out')
      this.set('offline')
      void this.persist()
      this.retry = setTimeout(() => void this.run(), this.wait)
      this.wait = Math.min(this.wait * 2, 60_000)
    }
  }

  /** Asks the browser not to clear what waits here for the server when it wants room. */
  private async persist() {
    if (!(await this.store.db.outbox(1)).length || (await navigator.storage?.persisted?.())) return
    await navigator.storage?.persist?.()
  }

  private async push() {
    // Pictures first: a card must not arrive elsewhere before its picture can be asked for. Other files last: a long film
    // must not keep the words of a wall waiting.
    await this.pushFiles(true)
    await this.pushChanges()
    await this.pushFiles(false)
  }

  /** The server's space is full: until this time what waits is not sent again. */
  private noRoom = 0
  /** How often there came to be room: an answer to what was sent before that is an old one. */
  private raised = 0
  /** There may be room again. */
  roomier() {
    this.noRoom = 0
    this.raised++
    void this.run()
  }
  private async pushFiles(pictures: boolean) {
    if (Date.now() < this.noRoom) return
    if (pictures) this.noRoom = 0
    const { raised } = this
    for (const p of await this.store.db.pictures()) {
      if (!!p.small !== pictures) continue
      this.set('saving')
      try {
        if (p.small) {
          await this.api.sendPicture(p.hash, p.file)
          await this.api.sendSmall(p.hash, p.small)
        } else await this.api.sendFile(p.hash, p.file)
      } catch (e) {
        // No room now is not no for ever: the file waits here, and the words go on.
        if (e instanceof Refusal && e.code === 'no_room') {
          if (raised === this.raised) this.noRoom = Date.now() + ROOM_AGAIN
          return
        }
        if (!refused(e)) throw e // the server will never take it: the card stays without it
        this.onLost(p.hash)
      }
      await this.store.db.pictureSent(p.hash)
      this.onPicture(p.hash)
    }
  }

  private full = false
  private async pushChanges() {
    this.full = false
    // No room on the device: what was done goes straight to the server.
    while (this.store.broken && this.store.unkept.length) {
      const batch = this.store.unkept.slice(0, BATCH)
      await this.api.send(batch)
      this.store.kept(batch)
      this.store.tell()
    }
    let most = BATCH
    for (;;) {
      let batch = await this.store.db.outbox(most)
      if (!batch.length) return
      this.set('saving')
      let bytes = 0
      batch = batch.filter((c, i) => (bytes += JSON.stringify(c).length) < BYTES || i === 0)
      try {
        await this.api.send(batch.map(({ n: _, ...c }) => c))
        await this.store.db.sent(batch)
        most = Math.min(BATCH, most * 2)
      } catch (e) {
        if (e instanceof Refusal && e.code === 'clock') await this.restamp()
        // The link takes no more: what was written stays here, and what others write still comes.
        else if (e instanceof Refusal && e.code === 'full') return void (this.full = true)
        else if (!refused(e)) throw e
        // One change the server does not take must not hold back the others: it is looked for by halves.
        else if (batch.length > 1) most = Math.ceil(batch.length / 2)
        else await this.store.db.sent(batch)
      }
    }
  }

  private writing: Promise<unknown> = Promise.resolve()
  private forgetful = false
  /** Shows what came at once, and writes it down meanwhile: a large wall takes the device seconds to keep. */
  private reach(changes: Change[], seq: number, last: string): void {
    this.seq = seq
    this.last = last
    this.store.take(changes)
    this.writing = this.writing.then(async () => {
      if (this.forgetful) return
      // Without room, what comes is only in memory, and asked for again from here the next time.
      await this.store.db.keep(changes, false, this.store.holds, { seq, last }).catch(() => (this.forgetful = true))
    })
  }

  private async pull() {
    for (let more = true; more;) {
      const page = await this.api.changes(this.seq, this.last)
      if (page.again && this.seq) {
        // The server went back to a backup. It begins again from what it has, and gets back what only devices have.
        // A guest has nothing to give back: what they see is the owner's.
        this.reach([], 0, '')
        await this.writing
        if (!page.things) await this.store.db.sendAll()
        this.again = true
      }
      const last = page.seq ?? page.changes.at(-1)?.seq
      if (last !== undefined) {
        // What a guest gets is in no order: there is no last one to go by.
        this.reach(page.changes, last, (page.seq === undefined && page.changes.at(-1)?.id) || '')
      }
      if (page.things) {
        await this.writing
        await this.store.keepOnly(page.things)
      }
      more = page.more
    }
    await this.writing
  }

  /** This device's clock runs ahead, so its changes are stamped again with the server's time. */
  private async restamp() {
    this.store.clock.correct((await this.api.status()).now)
    const waiting = (await this.store.db.outbox(1_000_000)).map((c) => ({ ...c, at: this.store.clock.stamp() }))
    await this.store.db.rewrite(waiting)
    this.store.state.restamp(waiting)
  }
}

const refused = (e: unknown) =>
  e instanceof Refusal &&
  ['unclear', 'too_large', 'picture', 'hash', 'not_found', 'not_yours', 'role', 'full'].includes(e.code)
