import { useState } from 'react'
import type { Wall } from './data/model'
import type { Store } from './data/store'
import { t } from './i18n'
import { Button, Icon, Mark } from './ui/ui'

export function Side({
  store,
  wall,
  phone,
  guest,
  onWall,
  onFind,
  onAccount,
  onClose,
}: {
  store: Store
  wall: string
  phone: boolean
  guest: boolean
  onWall: (id: string) => void
  onFind: () => void
  onAccount: () => void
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
          </footer>
        )}
      </aside>
    </>
  )
}
