import type { Change } from './model'

/** What the device keeps, so that the walls open and change without a network: the change that holds for each field, the
 * changes the server has not had yet, and the pictures it has not had yet. */
export interface Waiting {
  hash: string
  file: Blob
  /** The small version of a picture; another file has none. */
  small?: Blob
}

const STORES = { held: 'key', outbox: 'n', pictures: 'hash', about: 'name' } as const
/** A file as its bytes. Safari keeps no files in a private window. */
type Bytes = { bytes: ArrayBuffer; type: string }
const bytesOf = async (b: Blob): Promise<Bytes> => ({ bytes: await b.arrayBuffer(), type: b.type })
const fileOf = (b: Blob | Bytes) => (b instanceof Blob ? b : new Blob([b.bytes], { type: b.type }))

type StoreName = keyof typeof STORES
type Held = Change & { key: string }
type Sent = Change & { n: number }

const done = (tx: IDBTransaction) =>
  new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok()
    tx.onabort = () => no(tx.error) // an error ends here too, and only now says which
  })

const answer = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })

export const LEFT = ' left by '
/** What windows that are gone could not write to the database of this name (Store.leave). */
export function leftBy(db: string): [string, Change[]][] {
  try {
    return Object.keys(localStorage)
      .filter((name) => name.startsWith(db + LEFT))
      .map((name) => [name, JSON.parse(localStorage.getItem(name)!) as Change[]])
  } catch {
    return [] // no storage
  }
}

export class DB {
  private constructor(
    private db: IDBDatabase,
    readonly name: string,
  ) {
    // Safari closes a database by itself at times, when the app was in the background.
    db.onclose = () =>
      void DB.connect(this.name).then(
        (again) => (this.db = again),
        () => {},
      )
  }

  static async open(name = 'wall'): Promise<DB> {
    return new DB(await DB.connect(name), name)
  }

  private static async connect(name: string): Promise<IDBDatabase> {
    const r = indexedDB.open(name, 1)
    r.onupgradeneeded = () => {
      for (const [store, keyPath] of Object.entries(STORES))
        r.result.createObjectStore(store, { keyPath, autoIncrement: keyPath === 'n' })
    }
    const db = await answer(r)
    db.onversionchange = () => db.close()
    return db
  }

  private tx(names: StoreName[], mode: IDBTransactionMode = 'readwrite') {
    return this.db.transaction(names, mode)
  }

  held(): Promise<Change[]> {
    return answer<Held[]>(this.tx(['held'], 'readonly').objectStore('held').getAll())
  }

  /** Keeps changes; those made here also wait for the server. `holds` says which are the latest of their field: asking the
   * database for each would take longer than all the rest. */
  async keep(changes: Change[], mine: boolean, holds: (c: Change) => boolean, upTo?: { seq: number; last: string }) {
    const tx = this.tx(['held', 'outbox', 'about'])
    const held = tx.objectStore('held')
    for (const c of changes) {
      if (holds(c)) held.put({ ...c, key: `${c.entity} ${c.field}` })
      if (mine) tx.objectStore('outbox').add(c)
    }
    if (upTo) for (const [name, value] of Object.entries(upTo)) tx.objectStore('about').put({ name, value })
    await done(tx)
  }

  /** The changes that wait for the server, oldest first. */
  outbox(most: number): Promise<Sent[]> {
    return answer<Sent[]>(this.tx(['outbox'], 'readonly').objectStore('outbox').getAll(undefined, most))
  }

  async sent(changes: Sent[]) {
    const tx = this.tx(['outbox'])
    for (const c of changes) tx.objectStore('outbox').delete(c.n)
    await done(tx)
  }

  /** Everything here waits for the server once more: it has lost some of it (Sync.pull). */
  async sendAll() {
    const tx = this.tx(['held', 'outbox'])
    const all = tx.objectStore('held').getAll() as IDBRequest<Held[]>
    all.onsuccess = () => {
      for (const { key: _, seq: __, ...c } of all.result) tx.objectStore('outbox').add(c)
    }
    await done(tx)
  }

  /** Writes waiting changes again, with new stamps (Sync.restamp). */
  async rewrite(changes: Sent[]) {
    const tx = this.tx(['held', 'outbox'])
    for (const { n, ...c } of changes) {
      tx.objectStore('outbox').put({ ...c, n })
      tx.objectStore('held').put({ ...c, key: `${c.entity} ${c.field}` })
    }
    await done(tx)
  }

  /** Forgets some things, whole. */
  async forget(ids: string[]) {
    const tx = this.tx(['held'])
    for (const id of ids) tx.objectStore('held').delete(IDBKeyRange.bound(`${id} `, `${id}!`))
    await done(tx)
  }

  async about<T>(name: string): Promise<T | undefined> {
    const row = await answer<{ value: T } | undefined>(this.tx(['about'], 'readonly').objectStore('about').get(name))
    return row?.value
  }

  async setAbout(name: string, value: unknown) {
    const tx = this.tx(['about'])
    tx.objectStore('about').put({ name, value })
    await done(tx)
  }

  async pictures(): Promise<Waiting[]> {
    type Kept = { hash: string; file: Blob | Bytes; small?: Blob | Bytes }
    const kept = await answer<Kept[]>(this.tx(['pictures'], 'readonly').objectStore('pictures').getAll())
    return kept.map(({ hash, file, small }) => ({ hash, file: fileOf(file), small: small && fileOf(small) }))
  }

  async addPicture({ hash, file, small }: Waiting) {
    const put = async (p: object) => {
      const tx = this.tx(['pictures'])
      tx.objectStore('pictures').put(p)
      await done(tx)
    }
    try {
      await put({ hash, file, small })
    } catch {
      await put({ hash, file: await bytesOf(file), small: small && (await bytesOf(small)) })
    }
  }

  async pictureSent(hash: string) {
    const tx = this.tx(['pictures'])
    tx.objectStore('pictures').delete(hash)
    await done(tx)
  }

  /** Forgets everything, when the person signs out. */
  async clear() {
    const names = Object.keys(STORES) as StoreName[]
    const tx = this.tx(names)
    for (const name of names) tx.objectStore(name).clear()
    await done(tx)
    for (const [name] of leftBy(this.name)) localStorage.removeItem(name)
  }

  close() {
    this.db.close()
  }
}
