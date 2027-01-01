import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Tip {
  text: string
  key?: string
  /** The middle of what it is about, and its top and bottom. */
  x: number
  top: number
  bottom: number
}

/** The name of what the mouse rests on, and the key that does the same: what has `data-tip` has one. A browser's own comes
 * late, and never on a button that was just made. */
export function Tips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let about: Element | null = null
    let timer = 0
    let last = 0
    const hide = () => {
      clearTimeout(timer)
      if (about) last = Date.now()
      about = null
      setTip(null)
    }
    const over = (e: PointerEvent) => {
      const el = e.pointerType === 'mouse' ? (e.target as Element).closest?.('[data-tip]') : null
      if (el === about) return
      hide()
      // What can be read on a button is not said again, unless it has a key to tell.
      if (!el || (!el.hasAttribute('aria-keyshortcuts') && el.querySelector('.label')?.getClientRects().length)) return
      about = el
      // From one button to the next there is no wait.
      timer = window.setTimeout(
        () => {
          if (!el.isConnected || !el.matches(':hover')) return
          const r = el.getBoundingClientRect()
          setTip({
            text: el.getAttribute('data-tip')!,
            key: el.getAttribute('aria-keyshortcuts') ?? undefined,
            x: r.x + r.width / 2,
            top: r.top,
            bottom: r.bottom,
          })
        },
        Date.now() - last < 300 ? 0 : 350,
      )
    }
    const all = { pointerover: over, pointerdown: hide, keydown: hide, wheel: hide } as const
    for (const [name, f] of Object.entries(all))
      addEventListener(name, f as EventListener, { passive: true, capture: true })
    return () => {
      clearTimeout(timer)
      for (const [name, f] of Object.entries(all)) removeEventListener(name, f as EventListener, { capture: true })
    }
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !tip) return
    const { offsetWidth: w, offsetHeight: h } = el
    const above = tip.top - h - 8
    el.style.left = `${Math.max(6, Math.min(tip.x - w / 2, innerWidth - w - 6))}px`
    el.style.top = `${above > 6 ? above : tip.bottom + 8}px`
  }, [tip])

  return (
    tip && (
      <div ref={ref} className="tip" aria-hidden="true">
        {tip.text}
        {tip.key && <kbd>{tip.key}</kbd>}
      </div>
    )
  )
}
