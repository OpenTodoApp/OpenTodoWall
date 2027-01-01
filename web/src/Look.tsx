import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { bare } from './board/inline'
import { partStyle } from './board/crop'
import { still } from './board/Board'
import type { Rect } from './board/geometry'
import { aboutLine } from './data/files'
import type { Card } from './data/model'
import type { Pictures } from './data/pictures'
import { t } from './i18n'
import { save } from './export'
import { openFile } from './Player'
import { Button } from './ui/ui'

/** The pictures of a wall, one after another, as large as the window. It opens from where the picture is, and goes back
 * there. */
export function Look({
  cards,
  first,
  pictures,
  from,
  onClose,
}: {
  cards: Card[]
  first: string
  pictures: Pictures
  /** Where a card is in the window, if it is in sight. */
  from: (id: string) => Rect | null
  onClose: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const start = Math.max(
    0,
    cards.findIndex((c) => c.id === first),
  )
  const [n, setN] = useState(start)
  const [near, setNear] = useState(false)
  const now = cards[n]!
  const go = (by: number) => {
    setNear(false)
    const to = Math.max(0, Math.min(cards.length - 1, n + by))
    strip.current?.children[to]?.scrollIntoView({
      behavior: still() ? 'instant' : 'smooth',
      inline: 'start',
      block: 'nearest',
    })
  }
  const box = (k: number) => strip.current?.children[k]?.querySelector<HTMLElement>('.looked')
  /** The picture's way between the wall and the middle of the window. */
  const way = (k: number, back: boolean) => {
    const el = box(k)
    const a = from(cards[k]!.id)
    if (!el || !a || still()) return
    const b = el.getBoundingClientRect()
    const there = {
      transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${a.w / b.width},${a.h / b.height})`,
      borderRadius: '10px',
    }
    const here = { transform: 'none', borderRadius: '4px' }
    return el.animate(back ? [here, there] : [there, here], {
      duration: back ? 220 : 320,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      fill: back ? 'forwards' : 'none',
    })
  }
  useLayoutEffect(() => {
    dialog.current!.showModal()
    strip.current!.children[start]?.scrollIntoView({ behavior: 'instant', inline: 'start', block: 'nearest' })
    way(start, false)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, [])
  useEffect(() => strip.current?.focus(), [])
  const leaving = useRef(false)
  const close = () => {
    if (leaving.current) return
    leaving.current = true
    setNear(false)
    dialog.current?.classList.add('leaving')
    const a = way(n, true)
    const end = () => dialog.current?.close()
    if (a) a.onfinish = end
    else end()
  }
  const zoom = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const [fx, fy] = [(e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height]
    setNear(!near)
    const slide = e.currentTarget.parentElement!
    const el = e.currentTarget
    if (!near)
      requestAnimationFrame(() =>
        slide.scrollTo(fx * el.offsetWidth - slide.clientWidth / 2, fy * el.offsetHeight - slide.clientHeight / 2),
      )
  }
  const said = bare(now.caption || now.text)
  return (
    <dialog
      ref={dialog}
      className="look"
      aria-label={said || t.picture}
      onClose={() => onClose(now.id)}
      onCancel={(e) => (e.preventDefault(), close())}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
        const leaves = e.key === ' ' && !(e.target as Element).closest('button')
        if (!leaves && (!by || near)) return
        e.preventDefault()
        if (by) go(by)
        else close()
      }}
    >
      <div
        ref={strip}
        className="strip"
        tabIndex={-1}
        onScroll={(e) => {
          const { scrollLeft, clientWidth } = e.currentTarget
          const k = Math.round(scrollLeft / clientWidth)
          if (k === n || !cards[k]) return
          setN(k)
          setNear(false)
        }}
      >
        {cards.map((c, k) => (
          <div
            key={c.id}
            className={`slide${near && k === n ? ' near' : ''}`}
            onClick={(e) => e.target === e.currentTarget && close()}
          >
            <div
              className="looked"
              style={{ '--ratio': c.w / c.h, backgroundColor: c.colors[0] } as React.CSSProperties}
              onClick={zoom}
            >
              {Math.abs(k - n) < 3 && (
                <img src={pictures.url(c.picture)} alt={c.caption || c.text || t.picture} style={partStyle(c)} />
              )}
            </div>
          </div>
        ))}
      </div>
      <header>
        <p dir="auto">{said}</p>
        {cards.length > 1 && (
          <small>
            {n + 1} / {cards.length}
          </small>
        )}
        {/^https?:/.test(now.url) && (
          <Button
            icon="open"
            label={t.openPage}
            onClick={() => window.open(now.url, '_blank', 'noopener,noreferrer')}
          />
        )}
        <Button
          icon="save"
          label={now.original ? t.downloadOriginal(aboutLine(now)) : t.download}
          onClick={async () => {
            if (now.original) return openFile({ ...now, file: now.original }, pictures, true)
            const file = await pictures.blob(now.picture, true)
            save(file, `${now.text || t.picture}.${file.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'}`)
          }}
        />
        <Button icon="close" label={t.close} onClick={close} />
      </header>
      {n > 0 && <Button icon="back" label={t.previous} className="button before" onClick={() => go(-1)} />}
      {n < cards.length - 1 && <Button icon="next" label={t.next} className="button after" onClick={() => go(1)} />}
    </dialog>
  )
}
