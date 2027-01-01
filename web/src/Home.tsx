import { useEffect, useRef, useState } from 'react'
import { coloursOf, contentOf, paintAll } from './board/paint'
import type { Source } from './board/paint'
import type { Pictures } from './data/pictures'
import type { Store } from './data/store'
import { ago, t } from './i18n'
import { Button, Icon } from './ui/ui'

/** All the walls, each as it is now: the pinned ones first, then the last ones worked on. */
export function Home({
  store,
  source,
  pictures,
  from,
  onWall,
  onNew,
  onCopy,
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
  onDelete: (id: string) => void
  onMenu: () => void
  onFind: () => void
}) {
  const [menu, setMenu] = useState('')
  const all = store.recent()

  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.tile .menu, .tile .more')
      ) {
        e.stopPropagation()
        setMenu('')
      }
    }
    addEventListener('pointerdown', close, true)
    addEventListener('keydown', close, true)
    return () => {
      removeEventListener('pointerdown', close, true)
      removeEventListener('keydown', close, true)
    }
  }, [menu])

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
      <ul>
        {all.map(({ wall, at }) => {
          const title = wall.title || t.untitled
          const does = (f: () => void) => () => (setMenu(''), f())
          return (
            <li key={wall.id} className="tile">
              <button
                type="button"
                className="open"
                aria-current={wall.id === from ? 'page' : undefined}
                onClick={(e) => onWall(wall.id, e.currentTarget.querySelector('canvas'))}
              >
                <Small wall={wall.id} at={at} source={source} pictures={pictures} />
                <b>
                  {wall.pinned && <Icon name="star" />}
                  {title}
                </b>
                <small>{ago(at)}</small>
              </button>
              <Button
                icon="more"
                className="button more"
                label={t.moreOf(title)}
                aria-expanded={menu === wall.id}
                onClick={() => setMenu(menu === wall.id ? '' : wall.id)}
              />
              {menu === wall.id && (
                <div className="float menu">
                  <Button
                    autoFocus
                    icon="star"
                    onClick={does(() => store.edit((d) => d.wall(wall.id, { pinned: !wall.pinned })))}
                  >
                    {wall.pinned ? t.unpin : t.pin}
                  </Button>
                  <Button icon="copy" onClick={does(() => onCopy(wall.id))}>
                    {t.duplicate}
                  </Button>
                  {all.length > 1 && (
                    <Button icon="trash" onClick={does(() => onDelete(wall.id))}>
                      {t.delete}
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** A wall, small. It is painted when it comes in sight, and again when something on it or its pictures changes. */
function Small({ wall, at, source, pictures }: { wall: string; at: number; source: Source; pictures: Pictures }) {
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
      const pad = 14
      const m = Math.min((w - 2 * pad) / all.w, (h - 2 * pad) / all.h, 0.6)
      g.scale(ratio, ratio)
      g.translate((w - all.w * m) / 2 - all.x * m, (h - all.h * m) / 2 - all.y * m)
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
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', soon)
    pictures.waiting.add(soon)
    return () => {
      cancelAnimationFrame(frame)
      sight.disconnect()
      size.disconnect()
      dark.removeEventListener('change', soon)
      pictures.waiting.delete(soon)
    }
  }, [wall, at, source, pictures])
  return <canvas ref={ref} />
}
