import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { table } from './board/cards'
import { contentOf } from './board/paint'
import { gridOf } from './board/grid'
import { naturalWidth } from './board/table'
import { headed, inside, reading, wordsOf } from './board/geometry'
import { bare, runsOf } from './board/inline'
import { styleOf, toggleLine } from './board/text'
import { pasted, pressed } from './board/writing'
import { cropOf, partStyle } from './board/crop'
import { Marks } from './ui/Marks'
import type { Card } from './data/model'
import { merge } from './data/merge'
import { about, aboutLine } from './data/files'
import type { Pictures } from './data/pictures'
import type { Store } from './data/store'
import { t } from './i18n'
import { isDark } from './board/colour'
import { Icon } from './ui/ui'

/** From so many cards on, those out of sight are not laid out until they come near. The heights they are given meanwhile are
 * a guess, and the page moves a little when the real ones come. */
const MANY = 300

/** A wall as a page, for a phone and for whoever listens to it: the same cards in reading order, section by section. */
export function Page({
  store,
  pictures,
  wall,
  found,
  onWall,
  onPicture,
  onFile,
  readonly,
  onComment,
  invite,
}: {
  store: Store
  pictures: Pictures
  wall: string
  found: Set<string> | null
  onWall: (id: string) => void
  onPicture: (id: string) => void
  onFile: (file: Card) => void
  readonly: boolean
  /** Opens what was said about a card; with `invite` every card asks for it. */
  onComment?: (id: string) => void
  invite: boolean
}) {
  const [writing, setWriting] = useState<string | null>(null)
  const all = store.cardsOf(wall)
  const parts = useMemo(() => partsOf(all), [all])
  if (!all.length) return <div className="page" />

  const said = store.commentsOf(wall)
  const card = (c: Card) => {
    const shown = face(c)
    const n = said.filter((o) => o.card === c.id && !o.done).length
    if (!shown || !onComment || (!n && !invite)) return shown
    return (
      <div key={c.id} className="talked">
        {shown}
        <button type="button" className="said-count" aria-label={t.comment} onClick={() => onComment(c.id)}>
          <Icon name="comment" />
          {n || ''}
        </button>
      </div>
    )
  }
  const face = (c: Card) => {
    if (found && !found.has(c.id)) return null
    switch (c.type) {
      case 'image':
        return (
          <figure key={c.id} className="card card-image">
            <button
              type="button"
              className="shot"
              data-picture={c.id}
              onClick={() => onPicture(c.id)}
              style={{ aspectRatio: `${c.w}/${c.h}`, backgroundColor: c.colors[0] }}
            >
              <img
                src={pictures.url(c.picture, cropOf(c).w > 0.5)}
                alt={c.caption || c.text || t.picture}
                loading="lazy"
                decoding="async"
                style={partStyle(c)}
              />
            </button>
            {c.caption && (
              <figcaption dir="auto">
                <Words text={c.caption} />
              </figcaption>
            )}
          </figure>
        )
      case 'palette':
        return (
          <div key={c.id} className="card card-palette">
            {c.colors.map((color, i) => (
              <span
                key={i}
                className="swatch"
                style={{ backgroundColor: color, color: isDark(color) ? '#fff' : '#111' }}
              >
                {color.slice(1)}
              </span>
            ))}
          </div>
        )
      case 'ink':
        return (
          <div key={c.id} className={`card card-ink ink-${c.color} stroke-${c.stroke}`}>
            <svg viewBox={`0 0 ${c.size}`} style={{ maxHeight: 240, maxWidth: c.w }} role="img" aria-label={t.drawing}>
              <path d={c.path} />
            </svg>
          </div>
        )
      case 'wall': {
        const inIt = store
          .cardsOf(c.to)
          .filter((o) => o.type === 'image')
          .slice(0, 4)
        return (
          <button key={c.id} type="button" className="card card-wall" onClick={() => onWall(c.to)}>
            <span className="door">
              <Icon name="wall" />
              {store.state.walls.get(c.to)?.title || t.untitled}
            </span>
            {inIt.length > 0 && (
              <span className="strip">
                {inIt.map((o) => (
                  <img key={o.id} src={pictures.url(o.picture, true)} alt="" loading="lazy" />
                ))}
              </span>
            )}
          </button>
        )
      }
      case 'link':
        return (
          <a
            key={c.id}
            className="card card-link"
            href={/^https?:/.test(c.url) ? c.url : undefined}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="site">{headed(c)}</span>
            <strong dir="auto">{c.text || c.url}</strong>
          </a>
        )
      case 'table':
        return (
          <TableCard
            key={c.id}
            card={c}
            readonly={readonly}
            onWrite={(text) => store.edit((d) => d.card(c.id, text ? { text } : { gone: true }))}
          />
        )
      case 'file':
        return c.picture ? (
          <button
            key={c.id}
            type="button"
            className="card card-image"
            onClick={() => onFile(c)}
            aria-label={c.text}
            style={{ aspectRatio: `${c.w}/${c.h}`, backgroundColor: c.colors[0] }}
          >
            <img src={pictures.url(c.picture, true)} alt="" loading="lazy" decoding="async" />
            {about(c).film ? <span className="play" /> : <span className="kind">{aboutLine(c)}</span>}
          </button>
        ) : (
          <button key={c.id} type="button" className="card card-link" onClick={() => onFile(c)}>
            <span className="site">{headed(c)}</span>
            <strong dir="auto">{c.text}</strong>
          </button>
        )
      default:
        return writing === c.id && c.type === 'task' ? (
          <input
            key={c.id}
            className="card card-task"
            autoFocus
            dir="auto"
            defaultValue={c.text}
            maxLength={500}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
            onBlur={(e) => {
              const text = e.target.value.trim()
              if (text) store.edit((d) => d.card(c.id, { text }))
              setWriting(null)
            }}
          />
        ) : writing === c.id ? (
          <NoteField key={c.id} id={c.id} color={c.color} store={store} onDone={() => setWriting(null)} />
        ) : (
          <Note
            key={c.id}
            card={c}
            readonly={readonly}
            onTick={(line) =>
              store.edit((d) =>
                d.card(c.id, c.type === 'task' ? { done: !c.done } : { text: toggleLine(c.text, line) }),
              )
            }
            onWrite={() => setWriting(c.id)}
          />
        )
    }
  }

  return (
    <div className={`page${all.length > MANY ? ' many' : ''}`}>
      {parts.map(({ zone, blocks }) => {
        const shown = blocks.map((b) => b.map(card)).filter((b) => b.some(Boolean))
        if (found && !shown.length) return null
        return (
          <section key={zone?.id ?? ''}>
            {zone && <h2 dir="auto">{zone.text}</h2>}
            {shown.map((b, i) => (b.length > 1 ? <Bricks key={i}>{b}</Bricks> : b))}
          </section>
        )
      })}
    </div>
  )
}

const Bricks = ({ children }: { children: React.ReactNode[] }) => (
  <div className="bricks">
    {[0, 1].map((k) => (
      <div key={k}>{children.filter((_, i) => i % 2 === k)}</div>
    ))}
  </div>
)

/** A table as wide as the page, or as its words need; pressed, it is written in place. */
function TableCard({ card, readonly, onWrite }: { card: Card; readonly: boolean; onWrite: (text: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [writing, setWriting] = useState(false)
  const now = useRef({ card, onWrite })
  useLayoutEffect(() => void (now.current = { card, onWrite }))
  const { text, w } = card
  const widthIn = (el: HTMLElement) => Math.max(el.clientWidth, Math.min(w, naturalWidth(text)))
  useLayoutEffect(() => {
    if (!writing) box.current!.replaceChildren(table(card, widthIn(box.current!)))
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only what the table shows
  }, [text, w, writing])
  // While it is written, news from elsewhere waits: the fields are the person's.
  useEffect(() => {
    if (!writing) return
    const el = box.current!
    const inner = document.createElement('div')
    inner.className = 'table'
    const before = now.current.card.text
    const done = () => {
      const made = grid.text()
      setWriting(false)
      if (made !== before) now.current.onWrite(made)
    }
    const grid = gridOf(before, widthIn(el), (h) => (inner.style.height = `${h}px`), done)
    inner.append(grid.el)
    el.replaceChildren(inner)
    grid.el.querySelector('textarea')!.focus()
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once each time it is written
  }, [writing])
  return (
    <div
      ref={box}
      className={`card card-table${writing ? ' written' : ''}`}
      onClick={() => !readonly && setWriting(true)}
    />
  )
}

const Words = ({ text }: { text: string }) =>
  runsOf(text).map(({ text, bold, italic, strike, url }, i) => {
    let el: React.ReactNode = text
    if (bold) el = <strong>{el}</strong>
    if (italic) el = <em>{el}</em>
    if (strike) el = <s>{el}</s>
    return url ? (
      <a key={i} href={url} target="_blank" rel="noopener noreferrer">
        {el}
      </a>
    ) : (
      <Fragment key={i}>{el}</Fragment>
    )
  })

/** The words of a note while they are written. Leaving the page keeps them, and what someone else writes meanwhile stays. */
function NoteField({ id, color, store, onDone }: { id: string; color: string; store: Store; onDone: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [first] = useState(() => store.state.cards.get(id)!.text)
  const before = useRef(first)
  const keep = useCallback(
    (last: boolean) => {
      const text = field.current!.value.trimEnd()
      const now = (store.state.cards.get(id)?.text ?? '').trimEnd()
      if (text.trim()) store.edit((d) => d.card(id, { text: merge(before.current.trimEnd(), text, now) }))
      else if (last) store.edit((d) => d.card(id, { gone: true }))
      before.current = text
    },
    [id, store],
  )
  useEffect(() => {
    const leave = () => keep(false)
    store.leaving.add(leave)
    return () => void store.leaving.delete(leave)
  }, [store, keep])
  return (
    <div className="written-note">
      <div className="float marks" role="toolbar" aria-label={t.edit}>
        <Marks />
      </div>
      <textarea
        ref={field}
        className={`card card-note${color ? ` paper-${color}` : ''}`}
        autoFocus
        onKeyDown={(e) => (e.key === 'Escape' ? e.currentTarget.blur() : pressed(e.nativeEvent, e.currentTarget))}
        onPaste={(e) => pasted(e.nativeEvent, e.currentTarget)}
        dir="auto"
        defaultValue={first}
        rows={first.split('\n').length + 1}
        onBlur={() => {
          keep(true)
          onDone()
        }}
      />
    </div>
  )
}

function Note({
  card,
  readonly,
  onTick,
  onWrite,
}: {
  card: Card
  readonly: boolean
  onTick: (line: number) => void
  onWrite: () => void
}) {
  return (
    <div
      className={`card card-${card.type}${card.color ? ` paper-${card.color}` : ''}${card.size === 'big' ? ' big' : ''}`}
      onClick={(e) => !readonly && !(e.target as Element).closest('a, button') && onWrite()}
    >
      {wordsOf(card)
        .split('\n')
        .map((written, i) => {
          const [style, text] = styleOf(written)
          if (style === 'heading')
            return (
              <h3 key={i} dir="auto">
                <Words text={text} />
              </h3>
            )
          const done = style === 'done'
          return (
            <p key={i} className={`line-${style}`} dir="auto">
              {style === 'item' && <span className="bullet" />}
              {(done || style === 'todo') && (
                <button
                  type="button"
                  className="tick"
                  role="checkbox"
                  aria-checked={done}
                  aria-label={bare(text)}
                  disabled={readonly}
                  onClick={() => onTick(i)}
                >
                  <Icon name="check" />
                </button>
              )}
              <span>{text ? <Words text={text} /> : ' '}</span>
            </p>
          )
        })}
      {!readonly && (
        <button type="button" className="only-read" onClick={onWrite}>
          {t.edit}
        </button>
      )}
    </div>
  )
}

/** The sections of a wall and what is in none, each as blocks: pictures that follow one another make one. */
export function partsOf(cards: Card[]): { zone?: Card; blocks: Card[][] }[] {
  const read = reading(60)
  const zones = cards.filter((c) => c.type === 'zone').sort(reading(200))
  const taken = new Set<string>()
  const parts = zones.map((zone) => {
    const mine = inside(zone, cards).filter((c) => !taken.has(c.id))
    for (const c of mine) taken.add(c.id)
    return { zone: zone as Card | undefined, y: zone.y, x: zone.x, blocks: blocksOf(mine.sort(read)) }
  })
  const rest = cards.filter((c) => c.type !== 'zone' && !taken.has(c.id)).sort(read)
  const first = contentOf(rest.length ? rest : cards)
  if (rest.length) parts.unshift({ zone: undefined, x: first.x, y: first.y, blocks: blocksOf(rest) })
  return parts
}

function blocksOf(cards: Card[]): Card[][] {
  const blocks: Card[][] = []
  for (const c of cards) {
    const last = blocks.at(-1)
    if (c.type === 'image' && last?.[0]?.type === 'image') last.push(c)
    else blocks.push([c])
  }
  return blocks
}
