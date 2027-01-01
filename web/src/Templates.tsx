import { useMemo } from 'react'
import type { Source } from './board/paint'
import type { PlannedWall } from './bring/plan'
import type { Pictures } from './data/pictures'
import type { Store } from './data/store'
import { Small } from './Home'
import { t } from './i18n'
import { badgeOf } from './ui/badge'
import { Badge } from './ui/ui'
import { sketchOf, templates } from './templates'

/** Ways to begin, on an empty wall: each is drawn small, as it will be. The person's own come first. */
export function Templates({
  store,
  source,
  pictures,
  onOwn,
  onPick,
}: {
  store: Store
  source: Source
  pictures: Pictures
  onOwn: (wall: string) => void
  onPick: (wall: PlannedWall) => void
}) {
  const all = useMemo(() => templates().map((o) => ({ ...o, sketch: sketchOf(o.wall) })), [])
  return (
    <div className="templates">
      {store.templates().map((w) => (
        <button key={w.id} type="button" onClick={() => onOwn(w.id)}>
          <span className="cover">
            <Small wall={w.id} at={0} source={source} pictures={pictures} />
          </span>
          <span>
            <Badge of={badgeOf(w)} />
            <em>{w.title || t.untitled}</em>
          </span>
        </button>
      ))}
      {all.map(({ shape, look, wall, sketch }) => (
        <button key={shape} type="button" onClick={() => onPick(wall)}>
          <svg viewBox={sketch.box} aria-hidden="true">
            {sketch.cards.map((c, i) =>
              c.type === 'palette' ? (
                c.colors.map((color, k) => {
                  const w = c.w / c.colors.length
                  return <rect key={`${i}-${k}`} x={c.x + k * w} y={c.y} width={w} height={c.h} fill={color} />
                })
              ) : (
                <rect
                  key={i}
                  className={c.big ? 'big' : c.type === 'zone' ? 'zone' : `note ${c.color}`}
                  x={c.x}
                  y={c.big ? c.y + 24 : c.y}
                  width={c.big ? c.w * 0.6 : c.w}
                  height={c.big ? 54 : c.h}
                  rx={16}
                />
              ),
            )}
          </svg>
          <span>
            <Badge of={look} />
            <em>{wall.title}</em>
          </span>
        </button>
      ))}
    </div>
  )
}
