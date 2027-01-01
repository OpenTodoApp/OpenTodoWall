import { useState } from 'react'
import type { OtherApp } from './api'
import type { Wall } from './data/model'
import type { Store } from './data/store'
import { t } from './i18n'
import { Button, hasMark, Icon, Mark, type MarkedApp } from './ui/ui'

const NAMES: Record<MarkedApp, string> = {
  opentodo: 'OpenTodo',
  family: 'OpenTodo Family',
  read: 'OpenTodo Read',
  wall: 'OpenTodo Wall',
}

/** The apps this version can draw, each with its name, and its host when the same app is there twice. */
function named(others: OtherApp[]) {
  const known = others.flatMap(({ app, url }) => (hasMark(app) ? [{ app, url }] : []))
  return known.map((a) => ({
    ...a,
    name: known.some((b) => b !== a && b.app === a.app) ? `${NAMES[a.app]} (${new URL(a.url).host})` : NAMES[a.app],
  }))
}

export function Side({
  store,
  wall,
  phone,
  guest,
  others,
  onWall,
  onFind,
  onAccount,
  onAbout,
  onClose,
}: {
  store: Store
  wall: string
  phone: boolean
  guest: boolean
  others: OtherApp[]
  onWall: (id: string) => void
  onFind: () => void
  onAccount: () => void
  onAbout: () => void
  onClose: () => void
}) {
  const [trash, setTrash] = useState(false)
  const deleted = store.deleted()
  const current = wall ? store.trail(wall) : []

  // The walls around the one shown are open in the list; the others are one row each.
  const row = (w: Wall, depth: number): React.ReactNode => {
    const inIt = depth < 6 && current.includes(w.id) ? store.cardsOf(w.id).filter((c) => c.type === 'wall') : []
    return (
      <li key={w.id}>
        <button
          type="button"
          className="row"
          style={{ paddingInlineStart: 8 + depth * 20 }}
          aria-current={w.id === wall ? 'page' : undefined}
          onClick={() => onWall(w.id)}
        >
          <Icon name="wall" />
          <span>{w.title || t.untitled}</span>
        </button>
        {inIt.length > 0 && (
          <ul>
            {inIt.map((c) => {
              const next = store.state.walls.get(c.to)
              return next && row(next, depth + 1)
            })}
          </ul>
        )}
      </li>
    )
  }
  const add = () => {
    let id = ''
    store.edit((d) => (id = d.add('wall', { title: t.newWall })))
    onWall(id)
  }

  const copy = () => {
    let id = ''
    store.edit((d) => (id = store.copyWall(d, wall, t.copyOf(store.state.walls.get(wall)?.title || t.untitled))))
    onWall(id)
  }

  return (
    <>
      {phone && <div className="veil" onClick={onClose} />}
      <aside className="side">
        <div className="logo">
          <Mark />
          Wall
        </div>
        <button type="button" className="row" onClick={onFind}>
          <Icon name="search" />
          <span>{t.search}</span>
          <kbd>/</kbd>
        </button>
        <header>
          <h2>{t.walls}</h2>
          {!guest && <Button icon="plus" label={t.newWall} onClick={add} />}
        </header>
        <ul className="walls">{store.tops().map((w) => row(w, 0))}</ul>
        {!guest && (
          <footer>
            {trash && (
              <ul>
                {deleted.map((w) => (
                  <li key={w.id} className="row">
                    <span>{w.title}</span>
                    <Button onClick={() => (store.edit((d) => d.wall(w.id, { gone: false })), onWall(w.id))}>
                      {t.restore}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {deleted.length > 0 && (
              <button type="button" className="row" aria-expanded={trash} onClick={() => setTrash(!trash)}>
                <Icon name="trash" />
                <span>{t.deleted}</span>
                <small>{deleted.length}</small>
              </button>
            )}
            {wall && !store.door(wall) && store.cardsOf(wall).length > 0 && (
              <button type="button" className="row" onClick={copy}>
                <Icon name="copy" />
                <span>{t.copyWall}</span>
              </button>
            )}
            {!store.door(wall) && store.tops().length > 1 && (
              <button type="button" className="row" onClick={() => store.edit((d) => d.wall(wall, { gone: true }))}>
                <Icon name="close" />
                <span>{t.deleteWall}</span>
              </button>
            )}
            <button type="button" className="row" onClick={onAccount}>
              <Icon name="person" />
              <span>{t.account}</span>
            </button>
            <button type="button" className="row" onClick={onAbout}>
              <Icon name="info" />
              <span>{t.aboutWall}</span>
            </button>
            {others.length > 0 && (
              <nav className="others" aria-label={t.yourApps}>
                {named(others).map((a) => (
                  <a key={a.url} href={a.url} referrerPolicy="no-referrer" aria-label={a.name} title={a.name}>
                    <Mark app={a.app} />
                  </a>
                ))}
              </nav>
            )}
          </footer>
        )}
      </aside>
    </>
  )
}
