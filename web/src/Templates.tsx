import { useMemo } from 'react'
import type { PlannedWall } from './bring/plan'
import { Badge } from './ui/ui'
import { sketchOf, templates } from './templates'

/** Ways to begin, on an empty wall: each is drawn small, as it will be. */
export function Templates({ onPick }: { onPick: (wall: PlannedWall) => void }) {
  const all = useMemo(() => templates().map((o) => ({ ...o, sketch: sketchOf(o.wall) })), [])
  return (
    <div className="templates">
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
            {wall.title}
          </span>
        </button>
      ))}
    </div>
  )
}
