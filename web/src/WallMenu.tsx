import { useEffect, useRef, type ReactNode } from 'react'
import type { Wall } from './data/model'
import type { Store } from './data/store'
import { t } from './i18n'
import { badgeOf, BADGES, SIGNS, type BadgeColour } from './ui/badge'
import { Badge, Button } from './ui/ui'

/** What one does with a wall: its colour and symbol, and the rest under them. */
export function WallMenu({
  store,
  wall,
  guest = false,
  children,
  onClose,
}: {
  store: Store
  wall: Wall
  /** Whoever came with a link changes how a wall looks; the rest is its owner's. */
  guest?: boolean
  children?: ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    // What opened it closes it too, by itself.
    const away = (e: Event) => (el.parentElement ?? el).contains(e.target as Node) || onClose()
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    el.querySelector<HTMLElement>('[aria-checked=true]')?.focus({ preventScroll: true })
    el.scrollIntoView({ block: 'nearest' })
    addEventListener('pointerdown', away, true)
    addEventListener('keydown', escape, true)
    return () => {
      removeEventListener('pointerdown', away, true)
      removeEventListener('keydown', escape, true)
    }
  }, [onClose])
  const now = badgeOf(wall)
  return (
    <div ref={ref} className="float menu wall-menu" role="dialog" aria-label={t.ofWall}>
      <div className="colours" role="radiogroup" aria-label={t.colourOf}>
        {(Object.keys(BADGES) as BadgeColour[]).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={now.colour === c}
            aria-label={t.badges[c]}
            data-tip={t.badges[c]}
            style={{ background: BADGES[c][1] }}
            onClick={() => store.edit((d) => d.wall(wall.id, { color: c }))}
          />
        ))}
      </div>
      <div className="signs" role="radiogroup" aria-label={t.symbol}>
        {SIGNS.map((sign, i) => (
          <button
            key={sign}
            type="button"
            role="radio"
            aria-checked={now.sign === sign}
            aria-label={t.signs[i]}
            data-tip={t.signs[i]}
            onClick={() => store.edit((d) => d.wall(wall.id, { icon: sign === 'wall' ? '' : sign }))}
          >
            <Badge of={{ sign, colour: now.colour }} plain={now.sign !== sign} />
          </button>
        ))}
      </div>
      {!guest && (
        <div className="rest">
          {!wall.template && (
            <Button
              icon="star"
              onClick={() => (onClose(), store.edit((d) => d.wall(wall.id, { pinned: !wall.pinned })))}
            >
              {wall.pinned ? t.unpin : t.pin}
            </Button>
          )}
          {children}
        </div>
      )}
    </div>
  )
}
