import { useEffect, useRef, useState } from 'react'
import { api, Refusal, type Person, type Status } from './api'
import { DB } from './data/db'
import { Pictures } from './data/pictures'
import { Store } from './data/store'
import { Sync } from './data/sync'
import { remeasure } from './board/text'
import { Gate } from './Gate'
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
}

/** Opens what this device keeps. When someone else's walls are on it, they go first. */
async function openSession(me: Person, version: string, demo: boolean): Promise<Session> {
  const db = await DB.open()
  const before = await db.about<Person>('me')
  if (before && before.id !== me.id) {
    await db.clear()
    await Pictures.forget()
  }
  await db.setAbout('me', me)
  const store = await Store.open(db)
  const pictures = new Pictures(db)
  await pictures.start()
  // The text is measured to be drawn, so its typeface must be here first.
  await Promise.all(
    ['400 15px', '650 19px', '720 72px'].map((f) => document.fonts.load(`${f} 'OpenTodo Inter'`)),
  ).catch(() => {})
  remeasure()
  return { me, version, demo, db, store, pictures, sync: new Sync(store, api) }
}

type View =
  | { is: 'opening' }
  | { is: 'gate'; setup: boolean; demo: boolean; version: string }
  | { is: 'wall'; session: Session }
  | { is: 'offline' }

export function App() {
  const [view, setView] = useState<View>({ is: 'opening' })
  const started = useRef(false)

  async function begin() {
    let status: Status | undefined
    try {
      status = await api.status()
    } catch (e) {
      if (!(e instanceof Refusal)) throw e
    }
    if (status?.me) return setView({ is: 'wall', session: await openSession(status.me, status.version, status.demo) })
    if (status) return setView({ is: 'gate', setup: status.setup, demo: status.demo, version: status.version })
    // No server: whoever used this device last goes on with what is on it.
    const db = await DB.open()
    const me = await db.about<Person>('me')
    db.close()
    setView(me ? { is: 'wall', session: await openSession(me, '', false) } : { is: 'offline' })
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
        setView({ is: 'gate', setup: false, demo: session.demo, version: session.version })
      }}
    />
  )
}
