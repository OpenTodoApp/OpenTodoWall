import { useEffect, useMemo, useState } from 'react'
import type { Board } from './board/Board'
import { rectOf } from './board/geometry'
import type { Store } from './data/store'
import { t } from './i18n'
import { partsOf } from './parts'
import { Button } from './ui/ui'

/** Shows a wall to others: all of it first, then a section at a time, or a card at a time when it has no sections. */
export function Present({
  board,
  store,
  wall,
  onClose,
}: {
  board: Board
  store: Store
  wall: string
  onClose: () => void
}) {
  // What is shown is what was there at the start: a card added meanwhile does not move the place one is at.
  const stops = useMemo(() => {
    const parts = partsOf(store.cardsOf(wall))
    const zones = parts.flatMap(({ zone, blocks }) => (zone ? [{ zone, cards: blocks.flat() }] : []))
    if (zones.length)
      return zones.map(({ zone, cards }) => ({ show: zone.id, with: [zone.id, ...cards.map((c) => c.id)] }))
    return parts.flatMap(({ blocks }) => blocks.flat().map((c) => ({ show: c.id, with: [c.id] })))
  }, [store, wall])
  const [n, setN] = useState(0)
  const go = (by: number) => setN((i) => Math.max(0, Math.min(stops.length, i + by)))

  useEffect(() => {
    const { room, readonly } = board
    board.room = { top: 24, bottom: 24, side: 24 }
    board.readonly = true
    board.select([])
    const root = document.documentElement
    root.requestFullscreen?.().catch(() => {}) // a phone may not
    return () => {
      board.room = room
      board.readonly = readonly
      board.setFound(null)
      if (document.fullscreenElement) void document.exitFullscreen()
      void board.fit()
    }
  }, [board])

  useEffect(() => {
    const show = () => {
      const stop = n > 0 ? stops[n - 1] : undefined
      const card = stop && store.state.cards.get(stop.show)
      board.setFound(stop ? new Set(stop.with) : null)
      if (card && !card.gone) void board.fitTo(rectOf(card), 2.5)
      else void board.fit()
    }
    // Without what was beside it the wall has more room, and in full screen still more: each comes a moment later.
    const room = new ResizeObserver(show)
    room.observe(document.querySelector('.stage')!)
    return () => room.disconnect()
  }, [board, store, stops, n])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const by: Record<string, number> = {
        ArrowRight: 1,
        ArrowDown: 1,
        PageDown: 1,
        ' ': 1,
        Enter: 1,
        ArrowLeft: -1,
        ArrowUp: -1,
        PageUp: -1,
      }
      e.stopPropagation()
      if (e.key === 'Escape') return onClose()
      if ((e.key === ' ' || e.key === 'Enter') && (e.target as Element).closest('button')) return
      const step = by[e.key]
      if (!step) return
      e.preventDefault()
      go(step)
    }
    // Before the keys of the wall
    addEventListener('keydown', down, true)
    const full = () => !document.fullscreenElement && onClose()
    document.addEventListener('fullscreenchange', full)
    return () => {
      removeEventListener('keydown', down, true)
      document.removeEventListener('fullscreenchange', full)
    }
  })

  return (
    <>
      <div className="paging" onClick={(e) => go(e.clientX < innerWidth / 3 ? -1 : 1)} />
      <div className="float presenter" role="toolbar" aria-label={t.present}>
        <Button icon="back" label={t.before} disabled={n === 0} onClick={() => go(-1)} />
        <span aria-live="polite">
          {n + 1} / {stops.length + 1}
        </span>
        <Button icon="next" label={t.next} disabled={n === stops.length} onClick={() => go(1)} />
        <Button icon="close" label={t.close} onClick={onClose} />
      </div>
    </>
  )
}
