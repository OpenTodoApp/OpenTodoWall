import { useEffect, useMemo, useRef, useState } from 'react'
import { countOf } from './bring/plan'
import type { Store } from './data/store'
import { t } from './i18n'
import type { Incoming } from './incoming'
import { Button } from './ui/ui'

/** Asks which wall something that came from elsewhere goes on. */
export function AddTo({
  store,
  incoming,
  first,
  onAdd,
  onClose,
}: {
  store: Store
  incoming: Incoming
  /** The wall chosen the last time. */
  first: string
  /** With '' for a new one. */
  onAdd: (wall: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector('select')?.focus()
  }, [])
  const walls = useMemo(() => {
    const all: { id: string; name: string }[] = []
    const put = (id: string, before: string, depth: number) => {
      const name = before + (store.state.walls.get(id)?.title || t.untitled)
      all.push({ id, name })
      if (depth < 6)
        for (const c of store.cardsOf(id))
          if (c.type === 'wall' && store.isOpen(c.to)) put(c.to, `${name} / `, depth + 1)
    }
    for (const w of store.tops()) put(w.id, '', 0)
    return all
  }, [store])
  const { plan } = incoming
  const [wall, setWall] = useState(plan ? '' : walls.some((w) => w.id === first) ? first : (walls[0]?.id ?? ''))
  const files = useMemo(() => incoming.files.map((f) => URL.createObjectURL(f)), [incoming])
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f)), [files])

  return (
    <dialog ref={dialog} className="panel add-to" onClose={onClose}>
      <header>
        <h1>{t.addToWall}</h1>
        <Button icon="close" label={t.close} onClick={() => dialog.current?.close()} />
      </header>
      <div className="coming">
        {files.map((f) => (
          <img key={f} src={f} alt="" />
        ))}
        {plan && (
          <p dir="auto">
            {plan.walls.get(plan.first)?.title}
            <small>{t.counted(countOf(plan))}</small>
          </p>
        )}
        {incoming.picture && <p dir="auto">{incoming.picture}</p>}
        {incoming.cards.map((c, i) => (
          <p key={i} dir="auto">
            {c.text}
            {c.url && <small>{c.url}</small>}
          </p>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onAdd(wall)
        }}
      >
        <select value={wall} aria-label={t.wall} onChange={(e) => setWall(e.target.value)}>
          {plan && <option value="">{t.newWall}</option>}
          {walls.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <Button type="submit" main disabled={!wall && !plan}>
          {t.add}
        </Button>
      </form>
    </dialog>
  )
}
