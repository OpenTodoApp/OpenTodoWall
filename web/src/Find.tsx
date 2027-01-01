import { useEffect, useRef, useState } from 'react'
import type { Card } from './data/model'
import type { Pictures } from './data/pictures'
import type { Store } from './data/store'
import { colourNamed, DOTS, matching, type Found } from './find'
import { t } from './i18n'
import type { IconName } from './ui/icons'
import { badgeOf, type Badge as Of } from './ui/badge'
import { Badge, Button, Icon } from './ui/ui'

/** One thing the app can do, and whether it can now. `key` does it without the menu. */
export type Command = [when: unknown | (() => boolean), name: string, icon: IconName, run: () => void, key?: string]

export const isOn = ([when]: Command) => !!(typeof when === 'function' ? when() : when)

/** How many rows of the cards found are shown. */
const MOST = 40

interface Row {
  id: string
  icon: IconName
  badge?: Of
  picture?: string
  name: string
  side?: string
  key?: string
  /** Where another group begins. */
  first?: boolean
  run: () => void
}

/** A key as it is written on a keyboard. */
export const keyName = (key: string) => (key === 'delete' ? '⌫' : key.replace(/.$/, (k) => k.toUpperCase()))

export const iconOf = (c: Card): IconName =>
  (
    ({
      wall: 'wall',
      zone: 'zone',
      palette: 'drop',
      task: 'task',
      table: 'table',
      file: 'file',
      link: 'link',
      ink: 'pen',
    }) as const
  )[c.type as 'wall'] ?? 'note'

/** One field to go anywhere and do anything: walls, what the app can do, and every card by its words or colours. */
export function Find({
  store,
  pictures,
  commands,
  found,
  query,
  color,
  wall,
  only,
  onQuery,
  onColor = () => {},
  onGo,
  onClose,
}: {
  store: Store
  pictures: Pictures
  commands: Command[]
  found: Found[]
  query: string
  color?: string
  /** The wall shown, which one does not look for. */
  wall: string
  /** Only a wall is asked for, and what for. */
  only?: string
  onQuery: (query: string) => void
  onColor?: (color: string | undefined) => void
  onGo: (wall: string, card?: string) => void
  onClose: () => void
}) {
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)

  const group = (rows: Row[]) => rows.map((r, i) => ({ ...r, first: i === 0 }))
  const isBare = !query.trim() && !color
  const walls = color ? [] : matching(store.recent(true), query, ({ wall: w }) => w.title)
  const does = color ? [] : matching(commands.filter(isOn), query, ([, name]) => name)
  const rows: Row[] = [
    ...group(
      walls
        .filter(({ wall: w }) => w.id !== wall)
        .slice(0, only ? MOST : isBare ? 4 : 8)
        .map(({ wall: w }) => ({
          id: w.id,
          icon: 'wall',
          badge: badgeOf(w),
          name: w.title || t.untitled,
          side: store.state.walls.get(store.door(w.id)?.wall ?? '')?.title,
          run: () => onGo(w.id),
        })),
    ),
    ...group(does.map(([, name, icon, run, key]) => ({ id: name, icon, name, key, run: () => (onClose(), run()) }))),
    ...group(
      found
        .filter((f) => f.card.type !== 'wall')
        .slice(0, MOST)
        .map(({ card, wall: w, text }) => ({
          id: card.id,
          icon: iconOf(card),
          picture: card.type === 'image' || card.type === 'link' ? card.picture : '',
          name: text.replace(/(^|\n)(# |- |\[.\] )/g, ' ').trim() || (card.type === 'palette' ? t.palette : t.picture),
          side: store.state.walls.get(w)?.title,
          run: () => onGo(w, card.id),
        })),
    ),
  ]
  const on = Math.min(at, rows.length - 1)
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [on])

  return (
    <div className="float find" role="dialog" aria-label={only ?? t.search}>
      <input
        autoFocus
        type="search"
        role="combobox"
        aria-expanded
        aria-controls="found"
        aria-activedescendant={rows[on] && `found-${on}`}
        value={query}
        placeholder={only ?? t.searchHint}
        aria-label={only ?? t.searchHint}
        autoComplete="off"
        enterKeyHint="go"
        onChange={(e) => {
          setAt(0)
          onQuery(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') onClose()
          const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
          if (by && rows.length) {
            e.preventDefault()
            setAt((on + by + rows.length) % rows.length)
          }
          if (e.key === 'Enter') {
            // Or the key would also press what has the focus next.
            e.preventDefault()
            rows[on]?.run()
          }
        }}
      />
      <Button icon="close" label={t.close} onClick={onClose} />
      {!only && (
        <div className="dots">
          {DOTS.map((d) => (
            <button
              key={d}
              type="button"
              aria-label={t.color(d)}
              aria-pressed={d === (color ?? colourNamed(query))}
              style={{ backgroundColor: d }}
              onClick={() => (setAt(0), onColor(color === d ? undefined : d))}
            />
          ))}
        </div>
      )}
      <ul ref={list} id="found" role="listbox" aria-label={t.search}>
        {rows.map((r, i) => (
          <li
            key={`${r.id} ${i}`}
            id={`found-${i}`}
            role="option"
            aria-selected={i === on}
            className={r.first && i ? 'first' : undefined}
            onPointerMove={() => i !== on && setAt(i)}
            onClick={r.run}
          >
            {r.picture ? (
              <img src={pictures.url(r.picture, true)} alt="" loading="lazy" />
            ) : r.badge ? (
              <Badge of={r.badge} />
            ) : (
              <Icon name={r.icon} />
            )}
            <span>{r.name}</span>
            {r.side && <small>{r.side}</small>}
            {r.key && <kbd>{keyName(r.key)}</kbd>}
          </li>
        ))}
        {!rows.length && <li className="nothing">{t.nothing}</li>}
      </ul>
    </div>
  )
}
