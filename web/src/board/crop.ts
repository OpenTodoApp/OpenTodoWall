import type { Card } from '../data/model'
import { clamp, type Rect } from './geometry'

const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 }
const LEAST = 0.02

/** The part of a picture that a card shows, in parts of the whole: `crop` is "x y w h", or '' for all of it. */
export function cropOf(c: { crop: string }): Rect {
  if (!c.crop) return WHOLE
  const [x, y, w, h] = c.crop.split(' ').map(Number) as [number, number, number, number]
  const ok = [x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w >= LEAST && h >= LEAST
  return ok && x + w <= 1.001 && y + h <= 1.001 ? { x, y, w, h } : WHOLE
}

/** Where a picture is in the box that shows a part of it. */
export function partStyle(c: { crop: string }): { [k: string]: string } {
  const { x, y, w, h } = cropOf(c)
  if (w === 1 && h === 1) return {}
  const part = (n: number) => `${Math.round(n * 1e5) / 1e3}%`
  return {
    position: 'absolute',
    objectFit: 'fill',
    maxWidth: 'none',
    width: part(1 / w),
    height: part(1 / h),
    left: part(-x / w),
    top: part(-y / h),
  }
}

/** What a card is when it shows a part of its picture, a box in the whole one as large as it is on the wall. */
export function cropped(all: Rect, part: Rect): Pick<Card, 'x' | 'y' | 'w' | 'h' | 'crop'> {
  const now = [part.x / all.w, part.y / all.h, part.w / all.w, part.h / all.h]
  const whole = now[2]! > 0.995 && now[3]! > 0.995
  const r = whole ? { ...all, x: 0, y: 0 } : part
  return {
    x: Math.round(all.x + r.x),
    y: Math.round(all.y + r.y),
    w: Math.round(r.w),
    h: Math.max(1, Math.round(r.h)),
    crop: whole ? '' : now.map((n) => Math.round(clamp(n, 0, 1) * 1e4) / 1e4).join(' '),
  }
}

/** The whole picture of a card over the wall, with a frame around the part that stays. */
export class Cropper {
  readonly el = document.createElement('div')
  private readonly all: Rect
  private frame: Rect
  private readonly marks: HTMLElement[] = []

  constructor(
    readonly card: Card,
    src: string,
    /** How large a pixel of the wall is on the screen. */
    private readonly zoom: () => number,
  ) {
    const was = cropOf(card)
    const [w, h] = [card.w / was.w, card.h / was.h]
    this.all = { x: card.x - was.x * w, y: card.y - was.y * h, w, h }
    this.frame = { x: was.x * w, y: was.y * h, w: card.w, h: card.h }
    this.el.className = 'crop'
    Object.assign(this.el.style, {
      transform: `translate(${this.all.x}px,${this.all.y}px)`,
      width: `${w}px`,
      height: `${h}px`,
    })
    const img = document.createElement('img')
    img.src = src
    img.alt = ''
    img.draggable = false
    const shade = part('crop-shade')
    const hole = part('crop-hole')
    shade.append(hole)
    const frame = part('crop-frame')
    for (const at of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const handle = part(`crop-handle crop-${at}`)
      handle.dataset.at = at
      frame.append(handle)
    }
    this.marks.push(hole, frame)
    this.el.append(img, shade, frame)
    this.el.addEventListener('pointerdown', this.down)
    this.show()
  }

  /** What the card becomes. */
  get now() {
    return cropped(this.all, this.frame)
  }
  get rect(): Rect {
    return { ...this.all }
  }

  whole() {
    this.frame = { ...this.all, x: 0, y: 0 }
    this.show()
  }

  private show() {
    const { x, y, w, h } = this.frame
    for (const m of this.marks)
      Object.assign(m.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` })
  }

  private down = (e: PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const at = (e.target as HTMLElement).dataset.at
    const { frame: was, all } = this
    const from = { x: e.clientX, y: e.clientY }
    const least = Math.min(40 / this.zoom(), all.w / 3, all.h / 3)
    this.el.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => {
      const [dx, dy] = [(m.clientX - from.x) / this.zoom(), (m.clientY - from.y) / this.zoom()]
      if (!at) {
        this.frame = { ...was, x: clamp(was.x + dx, 0, all.w - was.w), y: clamp(was.y + dy, 0, all.h - was.h) }
      } else {
        let [l, t, r, b] = [was.x, was.y, was.x + was.w, was.y + was.h]
        if (at.includes('w')) l = clamp(l + dx, 0, r - least)
        if (at.includes('e')) r = clamp(r + dx, l + least, all.w)
        if (at.includes('n')) t = clamp(t + dy, 0, b - least)
        if (at.includes('s')) b = clamp(b + dy, t + least, all.h)
        this.frame = { x: l, y: t, w: r - l, h: b - t }
      }
      this.show()
    }
    const stop = () => {
      this.el.removeEventListener('pointermove', move)
      this.el.removeEventListener('pointerup', stop)
      this.el.removeEventListener('pointercancel', stop)
    }
    this.el.addEventListener('pointermove', move)
    this.el.addEventListener('pointerup', stop)
    this.el.addEventListener('pointercancel', stop)
  }
}

function part(name: string) {
  const el = document.createElement('div')
  el.className = name
  return el
}
