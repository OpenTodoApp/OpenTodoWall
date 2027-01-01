import { useEffect, useRef, useState } from 'react'
import { api, guestAPI, Refusal, type API, type Guest, type Person, type Status } from './api'
import { DB } from './data/db'
import { Pictures } from './data/pictures'
import { Store } from './data/store'
import { Sync } from './data/sync'
import { keepColumns } from './board/columns'
import { remeasure } from './board/text'
import { Gate } from './Gate'
import { GuestGate } from './GuestGate'
import { Shell } from './Shell'
import { t } from './i18n'

export interface Session {
  me: Person
  version: string
  demo: boolean
  db: DB
  store: Store
  pictures: Pictures
  sync: Sync
  /** Set for whoever came with a link. */
  guest?: Guest
}

/** Opens what this device keeps. When someone else's walls are on it, they go first. */
async function openSession(
  me: Person,
  version: string,
  demo: boolean,
  { db: opened, api: its = api, guest }: { db?: DB; api?: API; guest?: Guest } = {},
): Promise<Session> {
  const db = opened ?? (await DB.open())
  const before = await db.about<Person>('me')
  if (before && before.id !== me.id) {
    await db.clear()
    await Pictures.forget()
  }
  // Closed here, and the server was not told: there was no network, or the page was left too soon.
  if (me.welcome && before?.id === me.id && before.welcome === false) {
    me = { ...me, welcome: false }
    void api.welcomed().catch(() => {})
  }
  await db.setAbout('me', me)
  const store = await Store.open(db)
  keepColumns(store)
  const pictures = new Pictures(db, its.base)
  const limits = guest?.limits ?? me.limits
  if (limits) pictures.limits = limits
  await pictures.start()
  // The text is measured to be drawn, so its typeface must be here first.
  await Promise.all(
    ['400 15px', '650 19px', '720 72px'].map((f) => document.fonts.load(`${f} 'OpenTodo Inter'`)),
  ).catch(() => {})
  remeasure()
  return { me, version, demo, db, store, pictures, sync: new Sync(store, its, guest && me.name), guest }
}

/** The link in the address, /g/<id>#<secret>. */
const linkInAddress = () => /^\/g\/([\w-]+)/.exec(location.pathname)?.[1]

/** How long the server may take before the app opens with what is on the device: a server at home, asked from elsewhere, is
 * not refused but silent. */
const SOON = 1500
const soon = <T,>(asked: Promise<T>): Promise<T | undefined> =>
  Promise.race([asked, new Promise<undefined>((ok) => setTimeout(ok, SOON))])
/** An answer, or nothing without a network; a link that has ended is thrown. */
const reached = <T,>(asked: Promise<T>): Promise<T | undefined> =>
  asked.catch((e) => {
    if (!(e instanceof Refusal) || e.code === 'no_link') throw e
    return undefined
  })

type View =
  | { is: 'opening' }
  | { is: 'gate'; setup: boolean; demo: boolean; version: string }
  | { is: 'wall'; session: Session }
  | { is: 'offline' }
  | { is: 'who'; guest: Guest; onIn: (name: string) => void }
  | { is: 'over' }

export function App() {
  const [view, setView] = useState<View>({ is: 'opening' })
  const started = useRef(false)

  /** Opens the wall of a link, in a database of its own: the owner of a Wall may be a guest of it too. */
  async function beginGuest(id: string) {
    const its = guestAPI(id)
    const db = await DB.open(`wall-guest-${id}`)
    let guest = await db.about<Guest>('guest')
    try {
      const secret = location.hash.slice(1)
      const asked = reached(secret ? its.open(secret) : its.status())
      const now = await (guest ? soon(asked) : asked)
      if (now) await db.setAbout('guest', (guest = now))
      if (!guest) return setView({ is: 'offline' })
    } catch (e) {
      if (!(e instanceof Refusal)) throw e
      return over(db, its) // the link has ended
    }
    const enter = async (name: string) => {
      const me = { id: `guest-${id}`, email: '', name }
      setView({ is: 'wall', session: await openSession(me, guest.version, false, { db, api: its, guest }) })
    }
    const name = (await db.about<Person>('me'))?.name
    if (name || guest.role === 'view') return enter(name ?? t.guest)
    setView({ is: 'who', guest, onIn: (who) => void enter(who) })
  }
  async function over(db: DB, its: API) {
    await db.clear()
    await Pictures.forget(its.base)
    setView({ is: 'over' })
  }

  async function begin() {
    const link = linkInAddress()
    if (link) return beginGuest(link)
    const db = await DB.open()
    const [me, last] = [await db.about<Person>('me'), await db.about<Status>('status')]
    const asked = reached(api.status())
    const status = await (me ? soon(asked) : asked)
    if (!status) {
      // No server, or not yet: whoever used this device last goes on with what is on it.
      if (!me) return setView({ is: 'offline' })
      const session = await openSession(me, last?.version ?? '', last?.demo ?? false, { db })
      setView({ is: 'wall', session })
      // When it does answer, it may know somebody else. Signed out, the app asks by itself (Sync).
      const late = await asked
      if (late?.me && late.me.id !== me.id) location.reload()
      else if (late?.me?.limits) session.pictures.limits = late.me.limits
      return
    }
    await db.setAbout('status', { ...status, me: undefined })
    if (status.me)
      return setView({ is: 'wall', session: await openSession(status.me, status.version, status.demo, { db }) })
    db.close()
    setView({ is: 'gate', setup: status.setup, demo: status.demo, version: status.version })
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    void begin()
  }, [])

  if (view.is === 'gate')
    return (
      <Gate
        setup={view.setup}
        demo={view.demo}
        onIn={(me) => void openSession(me, view.version, view.demo).then((session) => setView({ is: 'wall', session }))}
      />
    )
  if (view.is === 'who') return <GuestGate guest={view.guest} onIn={view.onIn} />
  if (view.is === 'over') return <main className="gate">{t.linkOver}</main>
  if (view.is === 'offline') return <main className="gate">{t.offline}</main>
  if (view.is === 'opening') return null
  const { session } = view
  return (
    <Shell
      key={session.me.id}
      session={session}
      onOut={async () => {
        await api.signOut()
        session.sync.stop()
        await session.db.clear()
        await Pictures.forget()
        location.assign('/')
      }}
      onSignIn={() => {
        session.sync.stop()
        if (session.guest) return void over(session.db, session.sync.api)
        setView({ is: 'gate', setup: false, demo: session.demo, version: session.version })
      }}
    />
  )
}
