import { onTheme } from './theme'
import { useCallback, useEffect, useRef, useState } from 'react'
import { coloursOf, contentOf, paintAll } from './board/paint'
import type { Source } from './board/paint'
import type { Wall } from './data/model'
import type { Pictures } from './data/pictures'
import type { Store } from './data/store'
import { ago, t } from './i18n'
import { badgeOf, BADGES } from './ui/badge'
import { Badge, Button, Icon } from './ui/ui'
import { WallMenu } from './WallMenu'

/** All the walls, each as it is now: the pinned ones first, then the last ones worked on. */
export function Home({
  store,
  source,
  pictures,
  from,
  onWall,
  onNew,
  onCopy,
  onTemplate,
  onDelete,
  onMenu,
  onFind,
}: {
  store: Store
  source: Source
  pictures: Pictures
  /** The wall one comes from, and goes back to. */
  from: string
  onWall: (id: string, tile: HTMLElement | null) => void
  onNew: () => void
  onCopy: (id: string) => void
  onTemplate: (id: string) => void
  onDelete: (id: string) => void
  onMenu: () => void
  onFind: () => void
}) {
  const [menu, setMenu] = useState('')
  const all = store.recent()
  const own = store.templates()

  const close = useCallback(() => setMenu(''), [])

  const tile = (wall: Wall, at: number) => {
    const title = wall.title || t.untitled
    const badge = badgeOf(wall)
    return (
      <li key={wall.id} className="tile">
        <button
          type="button"
          className="open"
          aria-current={wall.id === from ? 'page' : undefined}
          onClick={(e) => onWall(wall.id, e.currentTarget.querySelector('canvas'))}
        >
          <span className="cover" style={{ '--tint': BADGES[badge.colour][1] } as React.CSSProperties}>
            <Small wall={wall.id} at={at} source={source} pictures={pictures} />
            {!store.cardsOf(wall.id).length && <Badge of={badge} />}
          </span>
          <Badge of={badge} />
          <b>{title}</b>
          <small>
            {wall.pinned && <Icon name="star" />}
            {ago(at)}
          </small>
        </button>
        <Button
          icon="more"
          className="button etc"
          label={t.moreOf(title)}
          aria-expanded={menu === wall.id}
          onClick={() => setMenu(menu === wall.id ? '' : wall.id)}
        />
        {menu === wall.id && (
          <WallMenu store={store} wall={wall} onClose={close}>
            <Button icon="copy" onClick={() => (close(), onCopy(wall.id))}>
              {wall.template ? t.newFrom : t.duplicate}
            </Button>
            {!wall.template && (
              <Button icon="template" onClick={() => (close(), onTemplate(wall.id))}>
                {t.saveTemplate}
              </Button>
            )}
            {(wall.template || all.length > 1) && (
              <Button icon="trash" onClick={() => (close(), onDelete(wall.id))}>
                {t.delete}
              </Button>
            )}
          </WallMenu>
        )}
      </li>
    )
  }

  return (
    <section className="home">
      <header>
        <Button icon="menu" label={t.menu} onClick={onMenu} />
        <h1>{t.walls}</h1>
        <Button icon="search" label={t.search} onClick={onFind} />
        <Button main icon="plus" onClick={onNew}>
          {t.newWall}
        </Button>
      </header>
      <ul>{all.map(({ wall, at }) => tile(wall, at))}</ul>
      {own.length > 0 && (
        <>
          <h2>{t.yourTemplates}</h2>
          <ul>{own.map((wall) => tile(wall, store.workedOn(wall.id)))}</ul>
        </>
      )}
    </section>
  )
}

/** A wall, small. It is painted when it comes in sight, and again when something on it or its pictures changes. */
export function Small({
  wall,
  at,
  source,
  pictures,
}: {
  wall: string
  at: number
  source: Source
  pictures: Pictures
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    let seen = false
    let frame = 0
    const paint = () => {
      frame = 0
      const ratio = Math.min(devicePixelRatio || 1, 2)
      const [w, h] = [el.clientWidth, el.clientHeight]
      const g = el.getContext('2d')
      if (!g || !w) return
      el.width = Math.round(w * ratio)
      el.height = Math.round(h * ratio)
      const cards = source.cards(wall)
      if (!cards.length) return
      const all = contentOf(cards)
      // From edge to edge, as the cover of a book: of a wall much taller or wider than that, as much as can still be told.
      const whole = Math.min(w / all.w, h / all.h)
      const m = Math.min(Math.max(w / all.w, h / all.h), whole * 1.7, 0.7)
      const [W, H] = [all.w * m, all.h * m]
      g.scale(ratio, ratio)
      g.translate((w - W) / 2 - all.x * m, (H > h ? 0 : (h - H) / 2) - all.y * m)
      g.scale(m, m)
      paintAll({ g, scale: m * ratio, colours: coloursOf(el), source, pictures }, wall)
    }
    const soon = () => {
      if (seen && !frame) frame = requestAnimationFrame(paint)
    }
    const sight = new IntersectionObserver(
      ([e]) => {
        if (!e!.isIntersecting || seen) return
        seen = true
        soon()
      },
      { rootMargin: '200px' },
    )
    sight.observe(el)
    const size = new ResizeObserver(soon)
    size.observe(el)
    const stop = onTheme(soon)
    pictures.waiting.add(soon)
    return () => {
      cancelAnimationFrame(frame)
      sight.disconnect()
      size.disconnect()
      stop()
      pictures.waiting.delete(soon)
    }
  }, [wall, at, source, pictures])
  return <canvas ref={ref} />
}
