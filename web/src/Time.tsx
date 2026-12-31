import { useEffect, useRef, useState } from 'react'
import type { Board } from './board/Board'
import type { Store } from './data/store'
import { describe, goBack, historyOf, sourceAt, stateAt, type Moment } from './history'
import { t } from './i18n'
import { Button } from './ui/ui'

/** The wall as it was: a line of everything that happened to it, to drag along or to play. */
export function Time({
  board,
  store,
  wall,
  onClose,
  onBack,
}: {
  board: Board
  store: Store
  wall: string
  onClose: () => void
  onBack: () => void
}) {
  const [all, setAll] = useState<Moment[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [n, setN] = useState(0)
  const [playing, setPlaying] = useState(false)
  const leaving = useRef(false)

  useEffect(() => {
    let gone = false
    historyOf(wall).then(
      (list) => {
        if (gone) return
        setAll(list)
        setN(list.length - 1)
        void board.fit()
      },
      () => !gone && setFailed(true),
    )
    return () => {
      gone = true
      if (!leaving.current) board.setPast(null)
    }
  }, [board, wall])

  useEffect(() => {
    if (all?.[n]) board.setPast(sourceAt(stateAt(all, n), store))
  }, [board, store, all, n])

  // A long history plays in about half a minute, a short one a step at a time.
  useEffect(() => {
    if (!playing || !all) return
    const by = Math.max(1, Math.ceil(all.length / 40))
    const timer = setInterval(() => setN((i) => Math.min(all.length - 1, i + by)), 750)
    return () => clearInterval(timer)
  }, [playing, all])
  const last = all ? all.length - 1 : 0
  useEffect(() => {
    if (n >= last) setPlaying(false)
  }, [n, last])

  const now = all?.[n]
  const when =
    now &&
    new Date(now.at).toLocaleString(t.language, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="float time" role="dialog" aria-label={t.history}>
      {failed ? (
        <p>{t.historyOffline}</p>
      ) : (
        <>
          <Button
            icon={playing ? 'pause' : 'play'}
            label={playing ? t.pause : t.play}
            disabled={!all}
            onClick={() => {
              if (!playing && n >= last) setN(0)
              setPlaying(!playing)
            }}
          />
          <div>
            <p aria-live="polite">
              <b>{now ? describe(now, t) : ' '}</b> <small>{when}</small>
            </p>
            <input
              type="range"
              min={0}
              max={last}
              value={n}
              disabled={!all}
              aria-label={t.history}
              aria-valuetext={now && `${describe(now, t)}, ${when}`}
              onChange={(e) => {
                setPlaying(false)
                setN(Number(e.target.value))
              }}
            />
          </div>
          <Button
            main
            disabled={!all || n >= last}
            onClick={() => {
              leaving.current = true
              goBack(store, wall, stateAt(all!, n))
              board.setPast(null)
              onClose()
              onBack()
            }}
          >
            {t.backHere}
          </Button>
        </>
      )}
      <Button icon="close" label={t.close} onClick={onClose} />
    </div>
  )
}
