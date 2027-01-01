import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isOn, keyName, type Command } from './Find'
import { t } from './i18n'
import { Button, Icon } from './ui/ui'

/** What can be done with what is under the pointer, in groups. The commands that can't be done now are left out. */
export function Menu({
  at,
  groups,
  papers,
  paper,
  onPaper,
  onRun,
  onClose,
}: {
  /** In the window. */
  at: { x: number; y: number }
  groups: () => Command[][]
  /** The colours of the paper of a note, when it is one. */
  papers: boolean
  paper: string | undefined
  onPaper: (name: string) => void
  onRun: (run: () => void) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState(at)
  /** The finger that asked for the menu may be over it when it is lifted: that is no press of what is there. */
  const pressed = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current!
    const { offsetWidth: w, offsetHeight: h } = el
    setPlace({
      x: Math.max(8, at.x + w > innerWidth - 8 ? at.x - w : at.x),
      y: Math.max(8, Math.min(at.y, innerHeight - h - 8)),
    })
    el.focus({ preventScroll: true })
  }, [at])

  useEffect(() => {
    const away = (e: Event) => ref.current?.contains(e.target as Node) || onClose()
    addEventListener('pointerdown', away, true)
    addEventListener('wheel', away, { passive: true })
    addEventListener('blur', onClose)
    addEventListener('resize', onClose)
    return () => {
      removeEventListener('pointerdown', away, true)
      removeEventListener('wheel', away)
      removeEventListener('blur', onClose)
      removeEventListener('resize', onClose)
    }
  }, [onClose])

  const go = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      return onClose()
    }
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const all = [...ref.current!.querySelectorAll('button')]
    const i = all.indexOf(document.activeElement as HTMLButtonElement)
    all.at(i < 0 && by < 0 ? -1 : (i + by) % all.length)?.focus()
  }

  return (
    <div
      ref={ref}
      className="float menu context"
      role="menu"
      aria-label={t.menu}
      tabIndex={-1}
      style={{ left: place.x, top: place.y }}
      onKeyDown={go}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={() => (pressed.current = true)}
      onClickCapture={(e) => e.detail > 0 && !pressed.current && e.stopPropagation()}
    >
      {groups()
        .map((g) => g.filter(isOn))
        .filter((g) => g.length)
        .map((g, i) => (
          <div key={i} role="group">
            {g.map(([, name, icon, run, key]) => (
              <button
                key={name}
                type="button"
                role="menuitem"
                className="button"
                aria-keyshortcuts={key}
                onClick={() => onRun(run)}
              >
                <Icon name={icon} />
                {name}
                {key && <kbd aria-hidden>{keyName(key)}</kbd>}
              </button>
            ))}
          </div>
        ))}
      {papers && (
        <div role="group" className="papers">
          {Object.entries(t.papers).map(([name, label]) => (
            <button
              key={name}
              type="button"
              role="menuitemradio"
              className={`dot paper-${name || 'white'}`}
              aria-label={label}
              data-tip={label}
              aria-checked={paper === name}
              aria-pressed={paper === name}
              onClick={() => onRun(() => onPaper(name))}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** What else there is to add, over the tools of a phone. */
export const Sheet = ({ items, onRun }: { items: () => Command[]; onRun: (run: () => void) => void }) => (
  <div className="float sheet" role="group" aria-label={t.more}>
    {items()
      .filter(isOn)
      .map(([, name, icon, run]) => (
        <Button key={name} icon={icon} onClick={() => onRun(run)}>
          {name}
        </Button>
      ))}
  </div>
)
