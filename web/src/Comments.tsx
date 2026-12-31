import { useEffect, useRef, useState } from 'react'
import type { Card, Comment } from './data/model'
import type { Store } from './data/store'
import { t } from './i18n'
import { Button } from './ui/ui'

/** What a card is called where it is talked about. */
const nameOf = (c: Card, store: Store) =>
  (c.type === 'wall' ? (store.state.walls.get(c.to)?.title ?? '') : c.text.replaceAll('\t', '  '))
    .replace(/(^|\n)(# |- |\[.\] )/g, ' ')
    .trim()
    .slice(0, 120) || (c.type === 'image' ? t.picture : c.type === 'palette' ? t.palette : t.drawing)

/** Beside the wall: what was said about its cards. */
export function Comments({
  store,
  wall,
  card,
  me,
  guest,
  phone,
  onCard,
  onClose,
}: {
  store: Store
  wall: string
  /** The card selected, which one can begin to talk about. */
  card: Card | undefined
  me: string
  guest: boolean
  phone: boolean
  onCard: (id: string) => void
  onClose: () => void
}) {
  const [settled, setSettled] = useState(false)
  const said = store.commentsOf(wall)
  const threads = store
    .cardsOf(wall)
    .map((c) => ({ card: c, all: said.filter((s) => s.card === c.id) }))
    .filter(({ card: c, all }) => all.length > 0 || c.id === card?.id)
    .map((th) => ({ ...th, open: th.all.some((s) => !s.done) || !th.all.length }))
  const done = threads.filter((th) => !th.open && th.card.id !== card?.id)
  // The one selected comes first, then the last one spoken about.
  const last = (all: Comment[]) => all.at(-1)?.when ?? 0
  const shown = threads
    .filter((th) => settled || !done.includes(th))
    .sort((a, b) => Number(b.card.id === card?.id) - Number(a.card.id === card?.id) || last(b.all) - last(a.all))

  return (
    <>
      {phone && <div className="veil" onClick={onClose} />}
      <aside className="shelf comments" aria-label={t.comments}>
        <header>
          <h2>{t.comments}</h2>
          <Button icon="close" label={t.close} onClick={onClose} />
        </header>
        <ul>
          {shown.map(({ card: c, all, open }) => (
            <li key={c.id} aria-current={c.id === card?.id || undefined}>
              <button type="button" className="about" dir="auto" onClick={() => onCard(c.id)}>
                {nameOf(c, store)}
              </button>
              {all.map((s) => (
                <Said
                  key={s.id}
                  comment={s}
                  onDelete={
                    !guest || (s.guest && s.by === me)
                      ? () => store.edit((d) => d.comment(s.id, { gone: true }))
                      : undefined
                  }
                />
              ))}
              <Say
                focus={c.id === card?.id && !phone}
                onSay={(text) =>
                  store.edit((d) =>
                    d.add('comment', { wall, card: c.id, text, by: me, when: Date.now(), done: false, gone: false }),
                  )
                }
              >
                {all.length > 0 && (
                  <Button
                    icon="check"
                    label={open ? t.settle : t.reopen}
                    aria-pressed={!open}
                    onClick={() => store.edit((d) => all.forEach((s) => d.comment(s.id, { done: open })))}
                  />
                )}
              </Say>
            </li>
          ))}
        </ul>
        {!shown.length && <p className="nothing">{t.noComments}</p>}
        {done.length > 0 && (
          <Button aria-expanded={settled} onClick={() => setSettled(!settled)}>
            {t.settled(done.length)}
          </Button>
        )}
      </aside>
    </>
  )
}

function Said({ comment, onDelete }: { comment: Comment; onDelete?: () => void }) {
  const at = new Date(comment.when)
  return (
    <div className="said">
      <p>
        <b dir="auto">{comment.by || t.guest}</b>{' '}
        <small>
          {comment.guest && `${t.guest} · `}
          {at.toLocaleString(t.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </small>
      </p>
      <p dir="auto">{comment.text}</p>
      {onDelete && <Button icon="trash" label={t.delete} onClick={onDelete} />}
    </div>
  )
}

function Say({ focus, onSay, children }: { focus: boolean; onSay: (text: string) => void; children: React.ReactNode }) {
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (focus) field.current?.focus()
  }, [focus])
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const text = field.current!.value.trim()
        if (!text) return
        onSay(text)
        field.current!.value = ''
      }}
    >
      <textarea
        ref={field}
        rows={1}
        dir="auto"
        maxLength={10_000}
        placeholder={t.say}
        aria-label={t.say}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            e.currentTarget.form!.requestSubmit()
          }
        }}
      />
      <Button type="submit" icon="send" label={t.send} />
      {children}
    </form>
  )
}
