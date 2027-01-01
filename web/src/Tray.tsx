import { useRef, useState } from 'react'
import { headed } from './board/geometry'
import { bare } from './board/inline'
import type { Card } from './data/model'
import type { Pictures } from './data/pictures'
import type { Store } from './data/store'
import { iconOf } from './Find'
import { t } from './i18n'
import { Button, Icon } from './ui/ui'

/** What a card dragged out of here is, for the wall it is dropped on. */
export const TRAY = 'application/x-opentodo-wall-tray'

/** Beside the wall: what has no place on it yet, the last first. */
export function Tray({
  store,
  pictures,
  wall,
  phone,
  takes,
  onText,
  onFiles,
  onPlace,
  onClose,
}: {
  store: Store
  pictures: Pictures
  wall: string
  phone: boolean
  /** Cards of the wall are held over it. */
  takes: boolean
  onText: (text: string) => void
  onFiles: (files: File[]) => void
  onPlace: (id: string) => void
  onClose: () => void
}) {
  const [words, setWords] = useState('')
  const files = useRef<HTMLInputElement>(null)
  const cards = store.asideOf(wall)
  return (
    <>
      {phone && <div className="veil" onClick={onClose} />}
      <aside className={`shelf tray${takes ? ' takes' : ''}`} aria-label={t.tray}>
        <header>
          <h2>{t.tray}</h2>
          <Button icon="image" label={t.image} onClick={() => files.current?.click()} />
          <input
            ref={files}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const list = [...(e.target.files ?? [])]
              e.target.value = ''
              onFiles(list)
            }}
          />
          <Button icon="close" label={t.close} onClick={onClose} />
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onText(words)
            setWords('')
          }}
        >
          <input
            value={words}
            placeholder={t.trayWrite}
            aria-label={t.trayWrite}
            autoComplete="off"
            maxLength={20_000}
            onChange={(e) => setWords(e.target.value)}
          />
        </form>
        {!cards.length && (
          <p className="empty">
            <Icon name="tray" />
            {t.trayEmpty}
          </p>
        )}
        <ul>
          {cards.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={c.picture ? 'with-picture' : `paper-${c.color || 'white'}`}
                draggable={!phone}
                aria-label={t.trayPlace(nameOf(c))}
                onDragStart={(e) => {
                  e.dataTransfer.setData(TRAY, c.id)
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onClick={() => onPlace(c.id)}
              >
                <Inside card={c} pictures={pictures} />
              </button>
              <Button
                icon="trash"
                label={`${t.delete} ${nameOf(c)}`}
                onClick={() => store.edit((d) => d.card(c.id, { gone: true }))}
              />
            </li>
          ))}
        </ul>
      </aside>
    </>
  )
}

const nameOf = (c: Card) =>
  bare(c.caption || c.text)
    .split('\n')[0]!
    .slice(0, 80) ||
  (t.spoken.kinds[c.type] ?? '')

function Inside({ card: c, pictures }: { card: Card; pictures: Pictures }) {
  if (c.type === 'palette')
    return (
      <span className="colours">
        {c.colors.map((color, i) => (
          <i key={i} style={{ background: color }} />
        ))}
      </span>
    )
  const site = headed(c)
  const text = c.type === 'image' ? c.caption : c.text.replace(/^(# |- )/gm, '').replace(/^\[.\] /gm, '◦ ')
  return (
    <>
      {c.picture && <img src={pictures.url(c.picture, true)} alt="" draggable={false} />}
      {!c.picture && c.type !== 'note' && c.type !== 'link' && <Icon name={iconOf(c)} />}
      {site && <small>{site}</small>}
      {text && <span dir="auto">{bare(text).replaceAll('\t', '  ')}</span>}
    </>
  )
}
