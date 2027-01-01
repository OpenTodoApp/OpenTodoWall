import { useState } from 'react'
import type { OtherApp, Person } from './api'
import type { Wall } from './data/model'
import type { Store } from './data/store'
import { t } from './i18n'
import { initials } from './people'
import { SETTINGS } from './settings/Settings'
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
  home,
  onHome,
  onNew,
  onCopy,
  me,
  settings,
  onSettings,
  onClose,
}: {
  store: Store
  wall: string
  phone: boolean
  guest: boolean
  others: OtherApp[]
  onWall: (id: string) => void
  onFind: () => void
  /** All the walls are shown, and what shows them. */
  home: boolean
  onHome: () => void
  onNew: () => void
  onCopy: (id: string) => void
  me: Person
  /** The settings are shown, and what shows them: all, or one section. */
  settings: boolean
  onSettings: (to: string) => void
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
          aria-current={w.id === wall && !home && !settings ? 'page' : undefined}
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
        {!guest && (
          <button type="button" className="row" aria-current={home ? 'page' : undefined} onClick={onHome}>
            <Icon name="walls" />
            <span>{t.allWalls}</span>
          </button>
        )}
        <header>
          <h2>{t.walls}</h2>
          {!guest && <Button icon="plus" label={t.newWall} onClick={onNew} />}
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
            {wall && !home && !settings && !store.door(wall) && store.cardsOf(wall).length > 0 && (
              <button type="button" className="row" onClick={() => onCopy(wall)}>
                <Icon name="copy" />
                <span>{t.copyWall}</span>
              </button>
            )}
            {!home && !settings && !store.door(wall) && store.tops().length > 1 && (
              <button type="button" className="row" onClick={() => store.edit((d) => d.wall(wall, { gone: true }))}>
                <Icon name="close" />
                <span>{t.deleteWall}</span>
              </button>
            )}
            {others.length > 0 && (
              <nav className="others" aria-label={t.yourApps}>
                {named(others).map((a) => (
                  <a key={a.url} href={a.url} referrerPolicy="no-referrer" aria-label={a.name} data-tip={a.name}>
                    <Mark app={a.app} />
                  </a>
                ))}
              </nav>
            )}
            <div className="me">
              <button type="button" className="row" onClick={() => onSettings(`${SETTINGS}/account`)}>
                <span className="face" aria-hidden="true">
                  {initials(me.name)}
                </span>
                <span>{me.name}</span>
              </button>
              <Button
                icon="settings"
                label={t.settings}
                aria-current={settings ? 'page' : undefined}
                onClick={() => onSettings(SETTINGS)}
              />
            </div>
          </footer>
        )}
      </aside>
    </>
  )
}
