import { Refusal, type API, type Onlooker } from '../api'
import { newID } from './clock'
import type { Store } from './store'

export type SyncState = 'saved' | 'saving' | 'offline' | 'signed out'

const BATCH = 400
const BYTES = 2 << 20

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
    this.store.onWrite = () => void this.run()
    addEventListener('online', this.wake)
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
    document.removeEventListener('visibilitychange', this.wake)
  }

  private wake = () => {
    if (document.visibilityState === 'visible') void this.run()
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
    this.running ??= this.loop().finally(() => (this.running = null))
    return this.running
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
      this.wait = 2000
      this.set('saved')
    } catch (e) {
      if (this.stopped) return
      if (e instanceof Refusal && ['signed_out', 'no_link'].includes(e.code)) return this.set('signed out')
      this.set('offline')
      this.retry = setTimeout(() => void this.run(), this.wait)
      this.wait = Math.min(this.wait * 2, 60_000)
    }
  }

  private async push() {
    // Pictures first: a card must not arrive elsewhere before its picture can be asked for. Other files last: a long film
    // must not keep the words of a wall waiting.
    await this.pushFiles(true)
    await this.pushChanges()
    await this.pushFiles(false)
  }

  private async pushFiles(pictures: boolean) {
    for (const p of await this.store.db.pictures()) {
      if (!!p.small !== pictures) continue
      this.set('saving')
      try {
        if (p.small) {
          await this.api.sendPicture(p.hash, p.file)
          await this.api.sendSmall(p.hash, p.small)
        } else await this.api.sendFile(p.hash, p.file)
      } catch (e) {
        if (!refused(e)) throw e // the server will never take it: the card stays without it
        this.onLost(p.hash)
      }
      await this.store.db.pictureSent(p.hash)
      this.onPicture(p.hash)
    }
  }

  private async pushChanges() {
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
        most = BATCH
      } catch (e) {
        if (e instanceof Refusal && e.code === 'clock') await this.restamp()
        else if (!refused(e)) throw e
        // One change the server cannot read must not hold back the others: they go one by one, without it.
        else if (batch.length > 1) most = 1
        else await this.store.db.sent(batch)
      }
    }
  }

  private async pull() {
    for (let more = true; more;) {
      const page = await this.api.changes(this.seq)
      const last = page.seq ?? page.changes.at(-1)?.seq
      if (last !== undefined) {
        await this.store.db.keep(page.changes, false, last)
        this.seq = last
        this.store.take(page.changes)
      }
      if (page.things) await this.store.keepOnly(page.things)
      more = page.more
    }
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
