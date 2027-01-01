import { onTheme } from '../theme'
import { merge } from '../data/merge'
import type { Card, Line } from '../data/model'
import type { Pictures } from '../data/pictures'
import type { Store } from '../data/store'
import { below, copy, move, type Clip } from './clip'
import { COLUMN, columnOf, EDGE, inOrder, isColumn, settled, stacked, TITLE as NAME, WIDTH } from './columns'
import { t } from '../i18n'
import { badgeOf } from '../ui/badge'
import { aligned, type Align } from './arrange'
import { MARKER, passes, STROKES, thinned, type Stroke } from './ink'
import { Cropper } from './crop'
import { doorWords, fill, show } from './cards'
import { gridOf } from './grid'
import {
  captionHeight,
  hasPicture,
  bounds,
  clamp,
  curve,
  HEAD,
  heightOfCard,
  holds,
  inside,
  isWords,
  shownOf,
  lens,
  lineAt,
  meets,
  PAD,
  reading,
  rectOf,
  smooth,
  snap,
  type Camera,
  type Guide,
  type Point,
  type Rect,
  wordsOf,
} from './geometry'
import {
  coloursOf,
  contentOf,
  paintCard,
  paintInside,
  paintLine,
  paintZone,
  type Brush,
  type Colours,
  type Source,
} from './paint'
import { nearOf } from './near'
import { heightOf, linesOf, tasksIn, toggleLine } from './text'
import { pasted, pressed } from './writing'
import { tidy, type Order } from './tidy'

/** From this many cards in view on, they are painted on the canvas: they are small by then, and a browser moves one
 * canvas far faster than hundreds of elements. Going back asks for fewer, so that it does not flicker between the two. */
const FAR = 130
const NEAR = 100
/** How long, in milliseconds, making elements may take in one frame, so that a move never waits for them. */
const PER_FRAME = 4
const ZOOM = { least: 0.03, most: 6 }
const TITLE = 56

type Drag =
  | { kind: 'pan'; from: Point; cam: Camera; moved: boolean; tap: boolean }
  | { kind: 'move'; from: Point; cards: Card[]; moved: boolean; lands?: Card[]; into?: Card }
  | { kind: 'size'; from: Point; card: Card; rect: Rect; moved: boolean }
  | { kind: 'line'; from: string; to: Point; over?: Card; moved: boolean }
  | { kind: 'lasso'; from: Point; to: Point; keep: Set<string>; moved: boolean }
  | { kind: 'pen'; points: Point[]; moved: boolean }
  | { kind: 'rub'; from: Point; gone: Set<string>; moved: boolean }

interface Node {
  el: HTMLElement
  card: Card
  /** The size of the canvas of a wall's card, and what it was painted from. */
  painted: string
}

/** The wall on the screen: what is seen of it, moving around it, and changing it with a pointer. React draws what is
 * around it (App.tsx) and is told through onChange. */
export class Board {
  wall = ''
  cam: Camera = { x: 0, y: 0, z: 1 }
  selected = new Set<string>()
  line: string | null = null
  pen = false
  /** What one draws with; `rub` takes drawings away. */
  tool: { color: string; stroke: Stroke; rub: boolean } = { color: '', stroke: '', rub: false }
  /** What was drawn since the pen was taken. */
  private lately: string[] = []
  /** A pen was seen: from then on, a finger moves the wall while one draws. */
  private stylus = false
  /** The card being written. */
  writing: string | null = null
  /** It was just made: its words belong to the same step. */
  private fresh = false
  /** The cards found by a search; the others step back. */
  found: Set<string> | null = null
  /** Another source than the store: the wall as it was. Nothing can be changed then. */
  past: Source | null = null
  /** Whoever looks may not change anything: a guest, or during a presentation. */
  readonly = false
  /** How many comments wait on each card. */
  private said = new Map<string, number>()
  /** Room the controls take, so that what is shown fits beside them. */
  room = { top: 64, bottom: 88, side: 48 }

  /** Something React shows has changed: the selection, a mode, the wall. */
  onChange: () => void = () => {}
  /** The wall shown is another one. */
  onWall: (wall: string) => void = () => {}
  /** Told when a file is to be opened. */
  onOpen: (file: Card) => void = () => {}
  /** Told when a picture is to be seen large. */
  onPicture: (picture: Card) => void = () => {}
  onZoom: (z: number) => void = () => {}
  /** Another part of the wall is seen. */
  onLook: () => void = () => {}
  /** The element that stays above the selection. */
  bar: HTMLElement | null = null

  private readonly under = document.createElement('canvas')
  private readonly world = document.createElement('div')
  private readonly over = document.createElement('canvas')
  /** Where the others point. */
  private readonly crowd = document.createElement('div')
  private pointing = new Map<string, HTMLElement>()
  private readonly sizer = handle('sizer')
  private readonly liner = handle('liner')
  private nodes = new Map<string, Node>()
  private view = { w: 0, h: 0, ratio: 1 }
  private colours!: Colours
  private far = false
  private due = 0
  /** What the canvas under the cards shows: as long as it covers the window, a moving camera only moves it. */
  private painted: { cam: Camera; window: Rect; at: number; took: number } | null = null
  private moving = false
  /** How much wider than the window the canvas under the cards is, on each side, and its pixels for each of the screen's. */
  private spread = { margin: 0, ratio: 1 }
  /** Where cards are shown while they move, instead of where they are. */
  private shown = new Map<string, Rect>()
  /** Where the cards of a column are on their way to, to make room for the one that is held over it. */
  private aims = new Map<string, Rect>()
  private aimed = 0
  /** How large what is held is now: over a column a picture becomes as wide as it. */
  private sizes = new Map<string, number>()
  /** Where the pointer that drags is, for a wall that moves on at the edge of the window. */
  private held: { p: Point; free: boolean } | null = null
  /** The place in a column for what is held over it. */
  private slots: Rect[] = []
  private pointers = new Map<number, Point>()
  private drag: Drag | null = null
  private pinch: { d: number; mid: Point } | null = null
  private guides: Guide[] = []
  private space = false
  private flight = 0
  private tween = 0
  /** The last places of a finger that moves the wall, which goes on for a moment when it is lifted. */
  private trace: { at: number; p: Point }[] = []
  /** The cards there were, and those that came or went since, which are seen to. */
  private were: { cards: Card[]; ids: Set<string> } | null = null
  private came = new Set<string>()
  private lastTap = { at: 0, p: { x: 0, y: 0 } }
  private calm: ReturnType<typeof setTimeout> | undefined
  private field: HTMLElement | null = null
  /** Whether whoever is here came with a link. */
  guest = false
  /** Told when cards dropped on a wall's card went there. */
  onSent: (cards: number, wall: string) => void = () => {}
  cropping: Cropper | null = null
  /** Where one looked before the picture came near to be cropped. */
  private cropFrom: Camera | null = null
  /** What is written in the field now. */
  private written = () => ''
  /** And what was there before. */
  private before = ''
  private readonly stops: (() => void)[] = []
  private readonly live: Source

  constructor(
    private readonly stage: HTMLElement,
    private readonly store: Store,
    private readonly pictures: Pictures,
  ) {
    this.live = {
      title: (id) => store.state.walls.get(id)?.title ?? '',
      badge: (id) => badgeOf(store.state.walls.get(id)),
      cards: (id) => store.cardsOf(id),
      lines: (id) => store.linesOf(id),
    }
    this.under.className = this.over.className = 'layer'
    this.world.className = 'world'
    this.crowd.className = 'crowd'
    stage.append(this.under, this.world, this.over, this.crowd, this.sizer, this.liner)
    this.colours = coloursOf(stage)

    const on = <K extends keyof HTMLElementEventMap>(
      name: K,
      f: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      stage.addEventListener(name, f, options)
      this.stops.push(() => stage.removeEventListener(name, f))
    }
    on('pointerdown', this.down)
    on('pointermove', this.move)
    on('pointerup', this.up)
    on('pointercancel', this.cancel)
    on('contextmenu', this.context)
    on('wheel', this.wheel, { passive: false })
    for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
      stage.addEventListener(name, this.gesture, { passive: false })
      this.stops.push(() => stage.removeEventListener(name, this.gesture))
    }
    const size = new ResizeObserver(() => (this.resize(), this.clear()))
    size.observe(stage)
    // A phone's keyboard covers the wall on iOS, and makes it smaller on Android.
    const phone = window.visualViewport
    phone?.addEventListener('resize', this.clear)
    const recolour = () => {
      this.colours = coloursOf(stage)
      this.repaint()
    }
    pictures.onLoad = () => this.repaint()
    this.stops.push(
      () => size.disconnect(),
      () => phone?.removeEventListener('resize', this.clear),
      onTheme(recolour),
      store.subscribe(() => this.changed()),
      () => store.leaving.delete(this.save),
    )
    store.leaving.add(this.save)
    this.resize()
  }

  destroy() {
    this.finish()
    cancelAnimationFrame(this.due)
    clearTimeout(this.calm)
    this.flight++
    this.tween++
    this.pictures.onLoad = () => {}
    for (const stop of this.stops) stop()
    this.stage.replaceChildren()
  }

  // What is there

  get source(): Source {
    return this.past ?? this.live
  }
  private get fixed(): boolean {
    return !!this.past || this.readonly
  }
  private get cards() {
    return this.source.cards(this.wall)
  }
  private get near() {
    return nearOf(this.cards)
  }
  /** The cards that are shown in a box, from the bottom to the top: where they are, or where they are being moved. */
  private in(r: Rect): Card[] {
    const { near, shown } = this
    if (!shown.size) return near.in(r)
    const moved = [...shown].flatMap(([id, at]) => (meets(at, r) && near.byId.get(id)) || [])
    const all = [...near.in(r).filter((c) => !shown.has(c.id)), ...moved]
    return moved.length ? all.sort((a, b) => near.order.get(a.id)! - near.order.get(b.id)!) : all
  }
  private card(id: string): Card | undefined {
    return this.near.byId.get(id)
  }
  /** What of it may be moved and changed. */
  private get free() {
    return this.chosen.filter((c) => !c.locked)
  }
  get chosen(): Card[] {
    const { near, selected } = this
    return [...selected]
      .flatMap((id) => near.byId.get(id) ?? [])
      .sort((a, b) => near.order.get(a.id)! - near.order.get(b.id)!)
  }
  private rect(c: Card): Rect {
    return this.shown.get(c.id) ?? rectOf(c)
  }

  private changed() {
    for (const id of this.selected) if (!this.card(id)) this.selected.delete(id)
    this.repaint()
    this.onChange()
  }

  // Drawing

  private asleep = false
  /** Draws nothing while the wall is shown as a page. */
  sleep(on: boolean) {
    this.asleep = on
    if (on) {
      for (const n of this.nodes.values()) n.el.remove()
      this.nodes.clear()
    } else this.repaint()
  }

  /** Where the stage is on the page: asked for once, as asking makes the browser lay the page out. */
  private corner: Point = { x: 0, y: 0 }

  private resize() {
    const { left, top } = this.stage.getBoundingClientRect()
    this.corner = { x: left, y: top }
    this.view = { w: this.stage.clientWidth, h: this.stage.clientHeight, ratio: Math.min(devicePixelRatio || 1, 2.5) }
    const { w, h, ratio } = this.view
    this.over.width = Math.round(w * ratio)
    this.over.height = Math.round(h * ratio)
    const margin = Math.round(Math.min(w, h) * 0.3)
    const [W, H] = [w + 2 * margin, h + 2 * margin]
    // Not more pixels than a phone has the memory for.
    this.spread = { margin, ratio: Math.min(ratio, Math.sqrt(9_000_000 / Math.max(1, W * H))) }
    this.under.width = Math.round(W * this.spread.ratio)
    this.under.height = Math.round(H * this.spread.ratio)
    this.under.style.width = `${W}px`
    this.under.style.height = `${H}px`
    this.painted = null
    this.frame()
  }

  /** Paints everything again, the walls inside the cards too. */
  private repaint() {
    for (const n of this.nodes.values()) n.painted = ''
    this.ask()
    this.settle()
  }

  ask() {
    this.painted = null
    this.askToMove()
  }
  private askToMove() {
    this.due ||= requestAnimationFrame(this.frame)
  }

  /** While the camera moves, the browser stretches what it has drawn; once it rests, it draws it again, sharp. */
  private settle() {
    this.moving = true
    this.world.classList.add('moving')
    clearTimeout(this.calm)
    this.calm = setTimeout(() => {
      this.moving = false
      this.world.classList.remove('moving')
      this.world.style.setProperty('--z', String(this.cam.z))
      this.sharpen()
      this.ask()
    }, 140)
  }

  /** What is seen of the wall. */
  get window(): Rect {
    const { cam, view } = this
    return { x: -cam.x / cam.z, y: -cam.y / cam.z, w: view.w / cam.z, h: view.h / cam.z }
  }

  private frame = () => {
    cancelAnimationFrame(this.due)
    this.due = 0
    if (!this.view.w || !this.wall || this.asleep) return
    if (this.aims.size || this.sizes.size) this.approach()
    this.drift()
    const { cam } = this
    const seen = this.window
    const visible = this.in(seen).reduce((n, c) => n + Number(c.type !== 'zone'), 0)
    this.far = !this.writing && visible > (this.far ? NEAR : FAR)
    if (this.far !== this.world.hidden || !this.covers(seen)) this.paintUnder()
    this.placeUnder()
    this.world.hidden = this.far
    if (!this.far) {
      this.world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`
      if (!this.place(seen)) this.askToMove()
    }
    this.crowd.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`
    this.crowd.style.setProperty('--k', String(1 / cam.z))
    this.paintOver()
    this.anchor()
  }

  private brush(g: CanvasRenderingContext2D, ratio = this.view.ratio): Brush {
    return {
      g,
      scale: this.cam.z * ratio,
      colours: this.colours,
      pictures: this.pictures,
      source: this.source,
    }
  }

  /** Clears a canvas and puts it in the wall's coordinates. */
  private enter(canvas: HTMLCanvasElement, ratio: number, margin = 0): CanvasRenderingContext2D {
    const g = canvas.getContext('2d')!
    const { x, y, z } = this.cam
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.setTransform(z * ratio, 0, 0, z * ratio, (x + margin) * ratio, (y + margin) * ratio)
    return g
  }

  /** Whether what is painted will do while the camera moves: it reaches as far as one sees, and is about as large. */
  private covers(seen: Rect): boolean {
    const { painted, moving, cam } = this
    if (!painted) return false
    if (cam === painted.cam) return true
    const k = cam.z / painted.cam.z
    if (!moving) return false
    // Zooming out fast one sees past its edge. A slow device shows that for a moment rather than stop to paint.
    if (performance.now() - painted.at < painted.took * 4) return true
    return k > 0.4 && k < 2 && within(seen, painted.window)
  }

  private placeUnder() {
    const { cam, painted } = this
    if (!painted) return
    const k = cam.z / painted.cam.z
    const { margin } = this.spread
    this.under.style.transform = `translate(${cam.x - (painted.cam.x + margin) * k}px,${cam.y - (painted.cam.y + margin) * k}px) scale(${k})`
  }

  private paintUnder() {
    const { margin, ratio } = this.spread
    const g = this.enter(this.under, ratio, margin)
    const { cam, colours } = this
    const edge = margin / cam.z
    const now = this.window
    const seen = { x: now.x - edge, y: now.y - edge, w: now.w + 2 * edge, h: now.h + 2 * edge }
    const start = performance.now()
    // The dots spread as the wall gets smaller, so there are always about as many.
    const step = 26 * 2 ** Math.max(0, Math.ceil(Math.log2(0.6 / cam.z)))
    const dot = 2 / cam.z
    g.fillStyle = colours.dot
    for (let x = Math.ceil(seen.x / step) * step; x < seen.x + seen.w; x += step)
      for (let y = Math.ceil(seen.y / step) * step; y < seen.y + seen.h; y += step)
        g.fillRect(x - dot / 2, y - dot / 2, dot, dot)

    const brush = this.brush(g, ratio)
    const dim = (on: boolean) => (g.globalAlpha = on ? 1 : 0.1)
    const isFound = (id: string) => !this.found || this.found.has(id)
    const cards = this.in(seen)
    for (const c of cards) {
      if (c.type !== 'zone') continue
      const r = this.rect(c)
      dim(isFound(c.id))
      paintZone(brush, c, r, this.writing !== c.id)
      if (this.selected.has(c.id)) this.ring(g, r, 18)
    }
    for (const r of this.slots) {
      g.beginPath()
      g.roundRect(r.x, r.y, r.w, r.h, 10)
      g.fillStyle = colours.accent
      g.globalAlpha = 0.14
      g.fill()
      g.globalAlpha = 1
    }
    const all = this.near.byId
    for (const l of this.source.lines(this.wall)) {
      const [a, b] = [all.get(l.a), all.get(l.b)]
      if (!a || !b) continue
      const [from, to] = [this.rect(a), this.rect(b)]
      if (
        Math.max(from.x + from.w, to.x + to.w) < seen.x ||
        Math.max(from.y + from.h, to.y + to.h) < seen.y ||
        Math.min(from.x, to.x) > seen.x + seen.w ||
        Math.min(from.y, to.y) > seen.y + seen.h
      )
        continue
      dim(isFound(a.id) && isFound(b.id))
      paintLine(brush, l, from, to, this.line === l.id)
    }
    if (this.far)
      for (const c of cards) {
        const r = this.rect(c)
        if (c.type === 'zone') continue
        dim(isFound(c.id))
        paintCard(brush, c, r)
        if (this.selected.has(c.id)) this.ring(g, r, 10)
      }
    g.globalAlpha = 1
    const at = performance.now()
    this.painted = { cam, window: seen, at, took: at - start }
  }

  private ring(g: CanvasRenderingContext2D, r: Rect, radius: number) {
    g.beginPath()
    g.roundRect(r.x, r.y, r.w, r.h, radius)
    g.lineWidth = 2 / this.cam.z
    g.strokeStyle = this.colours.accent
    g.stroke()
  }

  private hasOver = false
  private paintOver() {
    const { drag, cam } = this
    const busy =
      this.guides.length > 0 || (drag?.moved && (drag.kind === 'lasso' || drag.kind === 'pen' || drag.kind === 'line'))
    if (!busy && !this.hasOver) return
    const g = this.enter(this.over, this.view.ratio)
    this.hasOver = !!busy
    if (!busy) return
    g.strokeStyle = this.colours.accent
    g.lineWidth = 1.4 / cam.z
    for (const { axis, at, from, to } of this.guides) {
      g.beginPath()
      if (axis === 'x') g.rect(at, from, 0, to - from)
      else g.rect(from, at, to - from, 0)
      g.stroke()
    }
    if (drag?.kind === 'lasso') {
      const r = between(drag.from, drag.to)
      g.beginPath()
      g.rect(r.x, r.y, r.w, r.h)
      g.stroke()
      g.globalAlpha = 0.1
      g.fillStyle = this.colours.accent
      g.fill()
      g.globalAlpha = 1
    }
    if (drag?.kind === 'pen') {
      g.strokeStyle = this.colours.ink[this.tool.color] ?? this.colours.text
      g.lineWidth = STROKES[this.tool.stroke]
      g.lineCap = g.lineJoin = 'round'
      if (this.tool.stroke === 'marker') g.globalAlpha = MARKER
      g.stroke(new Path2D(smooth(drag.points)))
      g.globalAlpha = 1
    }
    if (drag?.kind === 'line') {
      const from = this.card(drag.from)
      if (!from) return
      const to = drag.over ? this.rect(drag.over) : { ...drag.to, w: 0, h: 0 }
      if (drag.over) this.ring(g, to, 10)
      paintLine(this.brush(g), { text: '', color: '', style: '', ends: '' }, this.rect(from), to, true)
    }
  }

  /** Makes, moves and removes the elements of the cards near the window. Says whether that is all of them. */
  private place(seen: Rect): boolean {
    const margin = 260 / this.cam.z
    const wide = { x: seen.x - margin, y: seen.y - margin, w: seen.w + 2 * margin, h: seen.h + 2 * margin }
    this.compare(this.cards)
    const left = new Set(this.nodes.keys())
    const start = performance.now()
    let all = true
    // What is in the window comes first, then what is around it, a few at a time.
    const cards = this.in(wide)
    const written = this.writing && this.card(this.writing)
    if (written && !cards.includes(written)) cards.push(written)
    const { order: orders } = this.near
    const near = cards.flatMap((c) => (c.type === 'zone' ? [] : [{ c, r: this.rect(c), order: orders.get(c.id)! }]))
    if (near.some(({ c }) => !this.nodes.has(c.id)))
      near.sort((a, b) => Number(meets(b.r, seen)) - Number(meets(a.r, seen)))
    for (const { c, r, order } of near) {
      let n = this.nodes.get(c.id)
      if (!n) {
        if (performance.now() - start > PER_FRAME) {
          all = false
          continue
        }
        const el = document.createElement('div')
        el.dataset.id = c.id
        n = { el, card: c, painted: '' }
        this.nodes.set(c.id, n)
        fill(el, c, this.pictures, this.source, c.w * this.cam.z * this.view.ratio)
        this.world.append(el)
        if (this.came.delete(c.id)) grow(el, true)
      } else if (n.card !== c) {
        // Only where it is may have changed, or what is in it.
        if (this.writing !== c.id && differs(n.card, c)) {
          fill(n.el, c, this.pictures, this.source, c.w * this.cam.z * this.view.ratio)
          n.painted = ''
        }
        n.card = c
      }
      left.delete(c.id)
      if (this.drag?.kind === 'size' && this.drag.card.id === c.id && (!c.h || c.caption))
        fill(n.el, { ...c, w: Math.round(r.w) }, this.pictures, this.source, 0)
      const { style, classList } = n.el
      style.transform = `translate(${r.x}px,${r.y}px)`
      style.width = `${r.w}px`
      if (this.writing !== c.id) style.height = `${r.h}px`
      style.zIndex = String(
        order + (this.drag?.kind === 'move' && this.shown.has(c.id) && !this.aims.has(c.id) ? 100_000 : 0),
      )
      classList.toggle('rubbed', this.drag?.kind === 'rub' && this.drag.gone.has(c.id))
      classList.toggle('cropping', this.cropping?.card.id === c.id)
      classList.toggle('selected', this.selected.has(c.id))
      classList.toggle('takes', this.drag?.kind === 'move' && this.drag.into?.id === c.id)
      classList.toggle('going', this.drag?.kind === 'move' && !!this.drag.into && this.selected.has(c.id))
      classList.toggle('lifted', this.drag?.kind === 'move' && this.drag.moved && this.selected.has(c.id))
      const said = this.past ? undefined : this.said.get(c.id)
      if (said) n.el.dataset.said = String(said)
      else delete n.el.dataset.said
      classList.toggle('dim', !!this.found && !this.found.has(c.id))
      if (c.type === 'wall' && !n.painted) this.paintMini(n, r)
    }
    for (const id of left) {
      const el = this.nodes.get(id)?.el
      if (el && this.came.delete(id)) {
        delete el.dataset.id
        void grow(el, false).finally(() => el.remove())
      } else el?.remove()
      this.nodes.delete(id)
    }
    if (all) this.came.clear()
    return all
  }

  /** What came and what went since the last time; when it is a lot, an import say, it is just there. */
  private compare(cards: Card[]) {
    if (this.were?.cards === cards) return
    const ids = new Set(cards.map((c) => c.id))
    const { were } = this
    this.were = { cards, ids }
    this.came.clear()
    if (!were || still()) return
    for (const id of ids) if (!were.ids.has(id)) this.came.add(id)
    for (const id of were.ids) if (!ids.has(id)) this.came.add(id)
    if (this.came.size > 60) this.came.clear()
  }

  private paintMini(n: Node, r: Rect) {
    const canvas = n.el.querySelector('canvas')
    if (!canvas) return
    const scale = Math.min(this.cam.z * this.view.ratio, 1800 / r.w)
    const [w, h] = [Math.max(1, Math.round(r.w * scale)), Math.max(1, Math.round(r.h * scale))]
    canvas.width = w
    canvas.height = h
    n.painted = `${w} ${h}`
    const g = canvas.getContext('2d')!
    g.scale(scale, scale)
    paintInside({ ...this.brush(g), scale }, n.card.to, { x: 0, y: 0, w: r.w, h: r.h }, 1)
    const title = n.el.querySelector('.door')
    if (title && this.writing !== n.card.id) title.replaceChildren(...doorWords(this.source, n.card.to))
  }

  /** Once the camera rests: pictures and walls inside cards as sharp as they are now large. */
  private sharpen() {
    if (this.far) return
    for (const n of this.nodes.values()) {
      const wide = n.card.w * this.cam.z * this.view.ratio
      if (n.card.picture) {
        const img = n.el.querySelector('img')
        if (img) show(img, n.card, this.pictures, wide)
      }
      if (n.card.type === 'wall') {
        const w = Math.round(Math.min(wide, 1800))
        if (!n.painted.startsWith(`${w} `)) this.paintMini(n, this.rect(n.card))
      }
    }
  }

  /** Keeps the bar and the handles at the selection. */
  /** Whether a note is being written. */
  get isNoted() {
    return !!this.writing && this.card(this.writing)?.type === 'note'
  }

  private anchor() {
    const { bar, cam, view } = this
    const note = this.writing && this.card(this.writing)
    const cards = note ? [note] : this.chosen
    const busy = !!(
      (this.writing && !this.isNoted) ||
      this.past ||
      this.found ||
      this.pen ||
      (this.drag?.moved && this.drag.kind !== 'pan')
    )
    const one = cards.length === 1 && !busy && !this.cropping
    // In a column a card is as wide as the column.
    const held = one && cards[0]!.type !== 'zone' && !!columnOf(this.near.zones, cards[0]!)
    this.liner.hidden = !one || !!note || this.readonly
    this.sizer.hidden = this.liner.hidden || held || !!cards[0]?.locked
    if (!cards.length || busy) {
      if (bar) bar.style.visibility = 'hidden'
      return
    }
    const r = this.cropping?.rect ?? bounds(cards.map((c) => this.rect(c)))
    const [x, y, X, Y] = [
      cam.x + r.x * cam.z,
      cam.y + r.y * cam.z,
      cam.x + (r.x + r.w) * cam.z,
      cam.y + (r.y + r.h) * cam.z,
    ]
    if (bar) {
      const [w, h] = [bar.offsetWidth, bar.offsetHeight]
      const above = y - h - 14 >= this.room.top - 8
      bar.style.visibility = 'visible'
      bar.style.transform = `translate(${Math.round(clamp((x + X) / 2 - w / 2, 8, Math.max(8, view.w - w - 8)))}px,${Math.round(
        clamp(above ? y - h - 14 : Y + 14, this.room.top - 8, view.h - h - this.room.bottom),
      )}px)`
    }
    if (one) {
      this.sizer.style.transform = `translate(${X}px,${Y}px)`
      this.liner.style.transform = `translate(${X}px,${(y + Y) / 2}px)`
    }
  }

  // The camera

  private at(p: Point): Point {
    return { x: (p.x - this.cam.x) / this.cam.z, y: (p.y - this.cam.y) / this.cam.z }
  }
  get centre(): Point {
    if (this.aim) return this.aim
    return this.at({ x: this.view.w / 2, y: (this.room.top + this.view.h - this.room.bottom) / 2 })
  }

  private look(cam: Camera) {
    this.cam = cam
    this.onZoom(cam.z)
    this.onLook()
    this.askToMove()
    this.settle()
  }

  zoomAt(p: Point, by: number) {
    this.flight++
    const z = clamp(this.cam.z * by, ZOOM.least, ZOOM.most)
    const k = z / this.cam.z
    this.look({ z, x: p.x - (p.x - this.cam.x) * k, y: p.y - (p.y - this.cam.y) * k })
    this.through()
  }
  zoomBy(by: number) {
    this.zoomAt({ x: this.view.w / 2, y: this.view.h / 2 }, by)
  }

  private fitting(r: Rect, most = 1, pad = this.room.side): Camera {
    const { w, h } = this.view
    const side = Math.min(pad, w * 0.06)
    const { top, bottom } = this.room
    const z = clamp(Math.min((w - 2 * side) / r.w, (h - top - bottom) / r.h), ZOOM.least, most)
    return { z, x: (w - r.w * z) / 2 - r.x * z, y: top + (h - top - bottom - r.h * z) / 2 - r.y * z }
  }

  fit(slow = true) {
    return this.fly(this.fitting(contentOf(this.cards)), slow ? 550 : 0)
  }
  fitTo(r: Rect, most?: number) {
    return this.fly(this.fitting(r, most), 550)
  }

  private fly(to: Camera, ms: number): Promise<void> {
    const flight = ++this.flight
    if (!ms || still()) {
      this.look(to)
      return Promise.resolve()
    }
    const from = this.cam
    const { w, h } = this.view
    const mid = (c: Camera) => ({ x: (w / 2 - c.x) / c.z, y: (h / 2 - c.y) / c.z })
    const [a, b] = [mid(from), mid(to)]
    const start = performance.now()
    return new Promise((done) => {
      const step = (now: number) => {
        if (flight !== this.flight) return done()
        const p = clamp((now - start) / ms, 0, 1)
        if (p === 1) {
          this.look(to)
          return done()
        }
        const e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2
        const z = from.z * (to.z / from.z) ** e
        // As the scale goes, so the middle goes: what is flown to stays on its way straight.
        const k = Math.abs(to.z / from.z - 1) < 0.01 ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z)
        this.look({ z, x: w / 2 - (a.x + (b.x - a.x) * k) * z, y: h / 2 - (a.y + (b.y - a.y) * k) * z })
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
  }

  /** Shows what someone else sees: all of it, as large as it fits here. */
  follow(r: Rect) {
    const { w, h } = this.view
    const z = clamp(Math.min(w / r.w, h / r.h), ZOOM.least, ZOOM.most)
    void this.fly({ z, x: w / 2 - (r.x + r.w / 2) * z, y: h / 2 - (r.y + r.h / 2) * z }, 260)
  }

  /** Shows where the others point on this wall. */
  setPeople(people: { id: string; name: string; color: string; at?: [number, number] }[]) {
    const left = new Set(this.pointing.keys())
    for (const p of people) {
      if (!p.at) continue
      left.delete(p.id)
      let el = this.pointing.get(p.id)
      if (!el) {
        el = document.createElement('div')
        el.className = 'pointing'
        el.style.setProperty('--who', p.color)
        const name = document.createElement('span')
        name.textContent = p.name
        el.append(name)
        this.pointing.set(p.id, el)
        this.crowd.append(el)
      }
      el.style.transform = `translate(${p.at[0]}px,${p.at[1]}px)`
    }
    for (const id of left) {
      this.pointing.get(id)?.remove()
      this.pointing.delete(id)
    }
  }

  setSaid(said: Map<string, number>) {
    const same = said.size === this.said.size && [...said].every(([id, n]) => this.said.get(id) === n)
    this.said = said
    if (!same) this.askToMove()
  }

  // From wall to wall

  /** Shows a wall, all of it, or as the camera given sees it. */
  open(wall: string, cam?: Camera) {
    this.finish()
    this.flight++
    this.tween++
    this.wall = wall
    this.were = null
    this.selected.clear()
    this.shown.clear()
    this.line = null
    this.drag = null
    this.far = false
    for (const n of this.nodes.values()) n.el.remove()
    this.nodes.clear()
    this.look(cam ?? this.fitting(contentOf(this.cards)))
    this.frame()
    this.onWall(wall)
    this.onChange()
  }

  /** Zoomed far enough into a wall's card, one is in that wall; far enough out of a wall, back in the one around it. The
   * camera does not jump: the card shows the wall itself, smaller. */
  private through() {
    if (this.past || this.found || this.drag || this.writing) return
    const { w, h } = this.view
    const mid = this.at({ x: w / 2, y: h / 2 })
    for (const c of this.near.at(mid))
      if (
        c.type === 'wall' &&
        this.live.cards(c.to).length &&
        (c.w * this.cam.z > w * 0.92 || c.h * this.cam.z > h * 0.98)
      )
        return this.into(c)
    const door = this.store.door(this.wall)
    if (!door || !this.cards.length) return
    const z = this.cam.z / lens(rectOf(door), contentOf(this.cards)).m
    if (door.w * z < w * 0.6 && door.h * z < h * 0.66) this.out(door)
  }
  private into(c: Card) {
    const { m, x, y } = lens(rectOf(c), contentOf(this.live.cards(c.to)))
    const { cam } = this
    this.open(c.to, { z: cam.z * m, x: cam.x + cam.z * x, y: cam.y + cam.z * y })
  }
  private out(door: Card) {
    const { m, x, y } = lens(rectOf(door), contentOf(this.cards))
    const z = this.cam.z / m
    this.open(door.wall, { z, x: this.cam.x - z * x, y: this.cam.y - z * y })
  }

  /** Goes to a wall from wherever this is, through its card when it is on this wall, and to a card on it. */
  async visit(wall: string, card?: string) {
    const target = () => {
      const c = card && this.card(card)
      return c ? this.fitTo(rectOf(c), 1.3) : this.fit()
    }
    if (wall === this.wall) return target()
    const door = this.cards.find((c) => c.type === 'wall' && c.to === wall)
    if (door && this.live.cards(wall).length && !still()) {
      const flight = this.flight + 1
      await this.fly(this.fitting(rectOf(door), 9, 0), 450)
      if (this.flight !== flight) return
      this.into(door)
    } else this.open(wall)
    return target()
  }

  // Changing the wall

  /** Shows a change of places as a movement, or at once to who wants less of it. */
  private glide(change: () => void, ms = 480) {
    const long = still() ? 0 : ms
    const [was, shown] = [this.near.byId, new Map(this.shown)]
    this.letGo()
    change()
    const run = ++this.tween
    const moves = this.cards.flatMap((c) => {
      const old = was.get(c.id)
      if (!old || (old === c && !shown.has(c.id))) return []
      const [from, to] = [shown.get(c.id) ?? rectOf(old), rectOf(c)]
      return !same(from, to) ? [{ id: c.id, from, to }] : []
    })
    const start = performance.now()
    const step = (now: number) => {
      if (run !== this.tween) return
      const p = long ? clamp((now - start) / long, 0, 1) : 1
      const e = 1 - (1 - p) ** 4
      const mix = (a: number, b: number) => a + (b - a) * e
      this.shown.clear()
      if (p < 1) {
        for (const { id, from, to } of moves)
          this.shown.set(id, { x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h) })
        requestAnimationFrame(step)
      } else this.repaint()
      this.ask()
    }
    step(start)
  }

  select(ids: Iterable<string>) {
    this.selected = new Set(ids)
    this.line = null
    this.ask()
    this.onChange()
  }
  selectAll() {
    this.select(this.cards.filter((c) => !c.locked).map((c) => c.id))
  }

  private get top() {
    return this.cards.reduce((z, c) => Math.max(z, c.z), 0)
  }

  /** Puts new cards on the wall, around a point or the middle of what is seen, and selects them. */
  add(cards: Partial<Card>[], at?: Point): string[] {
    if (this.fixed) return []
    let ids: string[] = []
    const made = cards.map((c) => ({ w: 260, x: 0, y: 0, text: '', size: '', url: '', due: '', ...c }) as Card)
    const h = (c: Card) => (isWords(c) ? heightOfCard(c) : c.h || 60)
    // A few come side by side; the person tidies them, or leaves them.
    const columns = Math.ceil(Math.sqrt(made.length))
    const wide = Math.max(...made.map((c) => c.w)) + 20
    const heights = Array<number>(columns).fill(0)
    const placed = made.map((c, i) => {
      const k = made.length < 4 ? i % columns : heights.indexOf(Math.min(...heights))
      const p = { x: k * wide, y: heights[k]! }
      heights[k]! += h(c) + 20
      return { ...c, ...p }
    })
    const column = at ? columnOf(this.near.zones, at) : this.inColumn()
    if (column) {
      // Just above where they go: the column puts them in order.
      const last = at ? undefined : this.chosen.find((c) => c.type !== 'zone')
      const end = at ? at.y : Math.min(column.y + column.h, last ? last.y + rectOf(last).h : Infinity) - 1
      const w = column.w - 2 * EDGE
      this.glide(
        () =>
          this.store.edit((d) => {
            ids = made.map((c, i) => {
              const tall = c.h && c.type !== 'palette' ? Math.round((c.h * w) / c.w) : c.h
              const next = { ...c, w, h: tall }
              const y = end - heightOfCard(next) / 2 + (i - made.length) / 100
              return d.add('card', { ...next, wall: this.wall, z: this.top + 1 + i, x: column.x + EDGE, y })
            })
          }),
        260,
      )
      this.select(ids)
      this.reveal(bounds(this.chosen.map(rectOf)))
      return ids
    }
    const all = bounds(placed.map((c) => ({ x: c.x, y: c.y, w: c.w, h: h(c) })))
    const top = this.top
    const box = { x: 0, y: 0, w: all.w, h: Math.max(all.h, 100) }
    const free = at ? undefined : this.freeSpot(box)
    const corner = free ?? { x: at!.x - all.w / 2, y: at!.y - Math.min(all.h / 2, 200) }
    this.store.edit((d) => {
      ids = placed.map((c, i) =>
        d.add('card', {
          ...c,
          wall: this.wall,
          z: top + 1 + i,
          x: Math.round(corner.x + c.x),
          y: Math.round(corner.y + c.y),
        }),
      )
    })
    this.select(ids)
    this.reveal(bounds(this.chosen.map(rectOf)))
    return ids
  }

  /** The column that what is added goes to: the one selected, or the one of the card selected. */
  private inColumn(): Card | undefined {
    const [one, more] = this.chosen
    return one && !more ? columnOf(this.near.zones, one) : undefined
  }

  /** The place nearest to the middle of the window where a box lies on no other card. */
  freeSpot({ w, h }: { w: number; h: number }): Point {
    const { centre } = this
    const { near } = this
    // In a section or out of it, never across its edge or on its name.
    const zones = this.cards.filter((c) => c.type === 'zone').map(rectOf)
    const across = (p: Rect) =>
      zones.some(
        (r) => meets(r, p) && (p.x < r.x || p.y < r.y + TITLE || p.x + p.w > r.x + r.w || p.y + p.h > r.y + r.h),
      )
    const free = (p: Rect) => !across(p) && !near.in(p).some((c) => c.type !== 'zone')
    const start = { x: centre.x - w / 2, y: centre.y - h / 2 }
    const step = 40
    for (let ring = 0; ring < 60; ring++) {
      let best: Point | undefined
      let far = Infinity
      for (let i = -ring; i <= ring; i++)
        for (const [dx, dy] of [
          [i, -ring],
          [i, ring],
          [-ring, i],
          [ring, i],
        ] as const) {
          const p = { x: start.x + dx * step, y: start.y + dy * step }
          const d = Math.hypot(dx, dy)
          if (d < far && free({ x: p.x - 16, y: p.y - 16, w: w + 32, h: h + 32 })) {
            best = p
            far = d
          }
        }
      if (best) return best
    }
    return start
  }

  /** Moves the window as little as it takes to see a box. */
  /** Selects a card, and moves no more than it takes to see it. */
  show(id: string) {
    this.select([id])
    this.reveal(bounds(this.chosen.map(rectOf)))
  }

  private reveal(r: Rect) {
    const { cam, view, room } = this
    const over = (from: number, to: number, a: number, b: number) =>
      from < a ? a - from : to > b ? Math.max(b - to, a - from) : 0
    const dx = over(cam.x + r.x * cam.z, cam.x + (r.x + r.w) * cam.z, 20, view.w - 20)
    const dy = over(cam.y + r.y * cam.z, cam.y + (r.y + r.h) * cam.z, room.top, view.h - room.bottom)
    if (dx || dy) void this.fly({ z: cam.z, x: cam.x + dx, y: cam.y + dy }, this.writing ? 0 : 350)
  }

  /** Keeps the card being written clear of a phone's keyboard. */
  private clear = () => {
    const c = this.writing && this.card(this.writing)
    const seen = window.visualViewport
    if (!c || !seen || seen.scale > 1.01) return
    const { cam, room } = this
    const r = this.rect(c)
    const end = Math.min(this.view.h, seen.offsetTop + seen.height - this.corner.y) - 16
    const low = cam.y + (r.y + r.h) * cam.z - end
    const spare = cam.y + r.y * cam.z - room.top
    // Of a card taller than what is left, one sees the end: that is where one writes.
    if (low > 0) this.look({ ...cam, y: cam.y - (r.h * cam.z > end - room.top ? low : Math.min(low, spare)) })
  }

  /** A new table, with room to begin. */
  addTable() {
    const [id] = this.add([{ type: 'table', text: '\t\t\n\t\t\n\t\t', w: 480 }])
    if (id) this.edit(id, true)
  }

  write(kind: 'note' | 'todo' | 'big' | 'task' = 'note', at?: Point) {
    const text = kind === 'todo' ? '[ ] ' : kind === 'big' ? '# ' : ''
    const [id] = this.add(
      [
        {
          type: kind === 'task' ? 'task' : 'note',
          text,
          w: kind === 'big' ? 640 : 280,
          size: kind === 'big' ? 'big' : '',
        },
      ],
      at && { x: at.x + 130, y: at.y + 30 },
    )
    if (id) this.edit(id, true)
  }

  /** A new wall, as a card on this one. */
  addWall(title: string) {
    let id = ''
    const { top } = this
    const p = this.freeSpot({ w: 380, h: 270 })
    this.store.edit((d) => {
      const wall = d.add('wall', { title })
      id = d.add('card', {
        type: 'wall',
        wall: this.wall,
        to: wall,
        w: 380,
        h: 270,
        x: Math.round(p.x),
        y: Math.round(p.y),
        z: top + 1,
      })
    })
    this.select([id])
    this.reveal(bounds(this.chosen.map(rectOf)))
    this.edit(id, true)
  }

  /** A zone around what is selected, or an empty one. */
  addZone(title: string) {
    const cards = this.chosen.filter((c) => c.type !== 'zone')
    const size = { x: 0, y: 0, w: 580, h: 330 }
    const r = cards.length ? bounds(cards.map(rectOf)) : { ...size, ...this.freeSpot(size) }
    let id = ''
    this.store.edit((d) => {
      id = d.add('card', {
        type: 'zone',
        wall: this.wall,
        text: title,
        x: Math.round(r.x - 22),
        y: Math.round(r.y - 66),
        w: Math.round(r.w + 44),
        h: Math.round(r.h + 88),
      })
    })
    this.select([id])
    this.reveal(bounds(this.chosen.map(rectOf)))
    this.edit(id, true)
  }

  /** A column of what is selected, or an empty one. */
  addColumn(title: string) {
    const cards = this.chosen.filter(inOrder).sort(reading(60))
    const r = cards.length ? bounds(cards.map(rectOf)) : undefined
    const p = r ? { x: r.x - EDGE, y: r.y - NAME } : this.freeSpot({ w: WIDTH, h: 130 })
    const zone = { type: 'zone' as const, size: COLUMN, x: Math.round(p.x), y: Math.round(p.y), w: WIDTH, h: 130 }
    let id = ''
    this.glide(() =>
      this.store.edit((d) => {
        id = d.add('card', { ...zone, wall: this.wall, text: title })
        const all = stacked({ ...this.store.blank(id), ...zone }, cards).cards
        all.forEach((c, i) =>
          d.card(c.id, { x: c.x, w: c.w, h: c.h, y: zone.y + NAME + i / 100 - heightOfCard(c) / 2 }),
        )
      }),
    )
    this.select([id])
    this.reveal(bounds(this.chosen.map(rectOf)))
    this.edit(id, true)
  }

  /** Makes a column of the section selected, or a section of the column. */
  turnColumn() {
    const [c] = this.chosen
    if (this.fixed || c?.type !== 'zone') return
    const on = !isColumn(c)
    this.glide(() =>
      this.store.edit((d) => d.card(c.id, on ? { size: COLUMN, w: c.w > 460 ? WIDTH : c.w } : { size: '' })),
    )
  }

  remove() {
    const cards = this.free
    const { line } = this
    if (this.fixed || (!cards.length && !line)) return 0
    this.glide(
      () =>
        this.store.edit((d) => {
          for (const c of cards) {
            d.card(c.id, { gone: true })
            if (c.type === 'wall') d.wall(c.to, { gone: true })
          }
          if (line) d.line(line, { gone: true })
        }),
      260,
    )
    this.select([])
    return cards.length + (line ? 1 : 0)
  }

  duplicate() {
    const cards = this.chosen
    if (this.fixed || !cards.length) return
    const { x, y } = bounds(cards.map(rectOf))
    let ids: string[] = []
    this.store.edit((d) => {
      ids = copy(this.store, d, cards, this.wall, { x: x + 28, y: y + 28 }, this.guest)
    })
    this.select(ids)
  }

  /** What is selected, to be pasted somewhere, with what is in the sections among it. Cut, it goes from here. */
  clip(cut = false): Clip | undefined {
    const cards = this.carried(cut ? this.free : this.chosen)
    if (!cards.length || (cut && this.fixed)) return undefined
    this.clipped = { site: location.origin, ids: cards.map((c) => c.id), cut }
    if (cut) {
      this.selected = new Set(this.clipped.ids)
      this.remove()
    }
    return this.clipped
  }
  /** What was copied last, for a menu, which cannot read what the system keeps. */
  clipped: Clip | undefined
  private cardsIn(clip: Clip): Card[] {
    return clip.ids.flatMap((id) => this.store.state.cards.get(id) ?? [])
  }
  hasAll(clip: Clip) {
    return this.cardsIn(clip).length === clip.ids.length
  }

  paste(clip: Clip, at?: Point) {
    const cards = this.cardsIn(clip)
    if (this.fixed || !cards.length) return
    const r = bounds(cards.map(rectOf))
    const to = at ?? this.freeSpot(r)
    let ids: string[] = []
    // Cut and not yet pasted, they are the cards themselves, with their history and what was said about them.
    const themselves = clip.cut && !this.guest && cards.every((c) => c.gone)
    this.store.edit((d) => {
      ids = themselves
        ? move(this.store, d, cards, this.wall, to)
        : copy(this.store, d, cards, this.wall, to, this.guest)
    })
    this.select(ids)
    const { window: seen } = this
    if (to.x < seen.x || to.y < seen.y || to.x + r.w > seen.x + seen.w || to.y + r.h > seen.y + seen.h)
      void this.fitTo({ ...r, ...to }, this.cam.z)
  }

  /** Takes cards off the wall, to wait beside it. Sections and walls are places, and stay. */
  aside(cards = this.free): number {
    const go = cards.filter((c) => c.type !== 'zone' && c.type !== 'wall')
    if (this.fixed || !go.length) return 0
    this.glide(() => this.store.edit((d) => go.forEach((c) => d.card(c.id, { aside: true }))), 220)
    this.select([])
    return go.length
  }
  /** The same with new ones. */
  addAside(cards: Partial<Card>[]) {
    this.store.edit((d) => {
      for (const c of cards) d.add('card', { w: 260, x: 0, y: 0, z: 0, ...c, wall: this.wall, aside: true })
    })
  }
  /** Gives one of them its place, with its middle at a point, or where there is room. */
  putDown(id: string, at?: Point) {
    const c = this.store.state.cards.get(id)
    if (this.fixed || !c?.aside) return
    const { w, h } = rectOf(c)
    const to = at ? { x: at.x - w / 2, y: at.y - Math.min(h / 2, 200) } : this.freeSpot({ w, h })
    this.store.edit((d) => move(this.store, d, [c], this.wall, to))
    this.select([id])
    this.reveal(bounds(this.chosen.map(rectOf)))
  }
  /** Whether a point of the window is over what waits beside the wall, and whether cards are held there now. */
  isBeside: (e: { clientX: number; clientY: number }) => boolean = () => false
  beside = false
  private setBeside(on: boolean) {
    if (on === this.beside) return
    this.beside = on
    this.onChange()
  }

  /** Sends cards to another wall, under what is there, and says how many went. */
  send(wall: string, cards = this.carried(this.free)): number {
    if (this.fixed || wall === this.wall) return 0
    let ids: string[] = []
    this.glide(
      () =>
        this.store.edit((d) => {
          ids = move(this.store, d, cards, wall, below(this.store, wall))
        }),
      220,
    )
    if (ids.length) this.select([])
    return ids.length
  }

  paper(color: string) {
    this.store.edit((d) => this.chosen.forEach((c) => c.type === 'note' && d.card(c.id, { color })))
  }

  /** The boxes of the note selected, as tasks under what is left of it. */
  makeTasks() {
    const [c] = this.chosen
    if (this.fixed || c?.type !== 'note') return
    const { tasks, rest } = tasksIn(c.text)
    if (!tasks.length) return
    const { top } = this
    const left = { ...c, text: rest }
    const cards = tasks.map((task) => ({ ...c, ...task, type: 'task' as const, color: '', size: '' }))
    const heights = cards.map((o) => rectOf({ ...o }).h + 10)
    const size = { w: c.w, h: heights.reduce((a, b) => a + b, -10) }
    let p: Point = { x: c.x, y: rest ? c.y + rectOf(left).h + 10 : c.y }
    if (this.cards.some((o) => o.id !== c.id && o.type !== 'zone' && meets(rectOf(o), { ...p, ...size })))
      p = this.freeSpot(size)
    const ids: string[] = []
    this.store.edit((d) => {
      d.card(c.id, rest ? { text: rest } : { gone: true })
      cards.forEach(({ text, done, w }, i) => {
        const y = heights.slice(0, i).reduce((a, b) => a + b, p.y)
        const at = { x: Math.round(p.x), y: Math.round(y), z: top + 1 + i }
        ids.push(d.add('card', { type: 'task', wall: this.wall, text, done, w, ...at }))
      })
    })
    this.select(ids)
    this.reveal(bounds(this.chosen.map(rectOf)))
  }

  /** The colours of the picture selected, as a card under it. */
  palette() {
    const [c] = this.chosen
    if (!c?.colors.length) return
    this.store.edit((d) =>
      d.add('card', {
        type: 'palette',
        wall: this.wall,
        colors: c.colors,
        x: c.x,
        y: c.y + rectOf(c).h + 14,
        w: c.w,
        h: 100,
        z: this.top + 1,
      }),
    )
  }

  /** Puts the wall, or what is selected, in order. */
  tidy(order: Order = 'reading') {
    if (this.fixed) return
    const all = this.live.cards(this.wall).filter((c) => !c.locked)
    const chosen = this.free
    const next = tidy(all, chosen, order)
    this.glide(() => this.store.edit((d) => next.forEach((c) => d.card(c.id, { x: c.x, y: c.y, w: c.w, h: c.h }))))
    if (!chosen.length) void this.fit()
  }

  /** Lines up what is selected, or spreads it evenly. */
  align(how: Align) {
    if (this.fixed) return
    const next = aligned(this.live.cards(this.wall), this.free, how)
    this.glide(() => this.store.edit((d) => next.forEach((to, id) => d.card(id, to))), 300)
  }

  /** Puts what is selected on top of the others, or under them. */
  layer(top: boolean) {
    if (this.fixed) return
    const cards = this.free.sort((a, b) => a.z - b.z)
    const least = this.cards.reduce((z, c) => Math.min(z, c.z), 0)
    this.store.edit((d) =>
      cards.forEach((c, i) => d.card(c.id, { z: top ? this.top + 1 + i : least - cards.length + i })),
    )
  }

  /** Keeps what is selected where it is, or lets it go. */
  lock() {
    if (this.fixed) return
    const locked = !this.chosen.every((c) => c.locked)
    this.store.edit((d) => this.chosen.forEach((c) => d.card(c.id, { locked })))
  }

  undo(redo = false) {
    if (this.fixed) return
    this.finish()
    this.glide(() => (redo ? this.store.redo() : this.store.undo()))
  }

  /** Moves the selection a little: the arrow keys. */
  nudge(dx: number, dy: number) {
    if (this.fixed) return
    const [one, more] = this.free
    const column = one && !more && one.type !== 'zone' ? columnOf(this.near.zones, one) : undefined
    if (one && column) {
      // In a column up and down change its order.
      const mid = (c: Card) => c.y + rectOf(c).h / 2
      const rest = inside(column, this.cards.filter(inOrder)).filter((c) =>
        dy < 0 ? mid(c) < mid(one) : mid(c) > mid(one),
      )
      const next = rest.sort((a, b) => (mid(a) - mid(b)) * Math.sign(dy))[0]
      if (!dy || !next) return
      const y = mid(next) + Math.sign(dy) - rectOf(one).h / 2
      return this.glide(() => this.store.edit((d) => d.card(one.id, { y })), 220)
    }
    this.store.edit((d) => this.carried(this.free).forEach((c) => d.card(c.id, { x: c.x + dx, y: c.y + dy })))
  }

  private read: { cards: Card[]; now: Card[] } | undefined
  /** The cards as one reads the wall. */
  get inOrder(): Card[] {
    const { cards } = this
    if (this.read?.cards !== cards) this.read = { cards, now: [...cards].sort(reading(60)) }
    return this.read.now
  }

  /** The next card, as one reads the wall: the Tab key. After the last there is none, and Tab goes on to what is beside the
   * wall. */
  step(back: boolean): Card | undefined {
    const cards = this.inOrder
    const i = cards.findIndex((c) => this.selected.has(c.id))
    const next = i < 0 ? cards.at(back ? -1 : 0) : cards[i + (back ? -1 : 1)]
    if (!next) return
    this.select([next.id])
    const r = rectOf(next)
    const seen = this.window
    if (r.x < seen.x || r.y < seen.y || r.x + r.w > seen.x + seen.w || r.y + r.h > seen.y + seen.h)
      void this.fitTo(r, this.cam.z)
    return next
  }

  /** Cards, with what is in the zones among them. */
  private carried(cards: Card[]): Card[] {
    const all = this.live.cards(this.wall)
    const set = new Map(cards.map((c) => [c.id, c]))
    for (const z of cards) if (z.type === 'zone') for (const c of inside(z, all)) set.set(c.id, c)
    return [...set.values()]
  }

  // Writing

  /** Opens a card's words. A card is written in place, in a field that looks like it. */
  edit(id: string, fresh = false) {
    const c = this.card(id)
    if (!c || this.fixed || c.locked || c.type === 'palette' || c.type === 'ink') return
    const under = hasPicture(c)
    this.finish()
    if (this.cam.z < 0.55)
      this.look({ ...this.fitting(rectOf(c), 1), z: Math.max(0.55, Math.min(1, this.fitting(rectOf(c), 1).z)) })
    this.writing = id
    this.before = c.type === 'wall' ? this.live.title(c.to) : under ? c.caption : c.text
    this.fresh = fresh
    this.frame()
    if (c.type === 'table') return this.editTable(c)
    const title = c.type === 'zone' || c.type === 'wall'
    const field = document.createElement(title ? 'input' : 'textarea')
    this.field = field
    this.written = () => field.value
    field.className = `field field-${c.type}${c.size === 'big' ? ' field-big' : ''}`
    field.value = c.type === 'wall' ? this.live.title(c.to) : under ? c.caption : c.text
    if (under) {
      field.className = 'field field-caption'
      field.placeholder = t.caption
      field.style.top = `${c.h}px`
      const shot = this.nodes.get(id)?.el.querySelector<HTMLElement>('.shot')
      if (shot) Object.assign(shot.style, { flex: 'none', height: `${c.h}px` })
    }
    field.dir = 'auto'
    field.setAttribute('aria-label', t.spoken.kinds[c.type] ?? t.note)
    const el = this.nodes.get(id)?.el
    const top = shownOf(c)
    if (top) field.style.top = `${top}px`
    if (c.type === 'zone' || !el) {
      field.style.transform = `translate(${c.x + 22}px,${c.y + 14}px)`
      field.style.width = `${c.w - 44}px`
      this.world.append(field)
    } else {
      el.classList.add('writing')
      el.append(field)
    }
    const grow = () => {
      if (!(field instanceof HTMLTextAreaElement) || !el) return
      field.style.height = '0'
      if (under) {
        const next = { ...c, caption: field.value || ' ' }
        const h = Math.max(captionHeight(next), field.scrollHeight)
        field.style.height = `${h}px`
        el.style.height = `${c.h + h}px`
        return this.makeRoom([next])
      }
      const words =
        heightOf(
          linesOf(
            wordsOf({ ...c, type: c.type === 'task' ? 'task' : 'note', text: field.value }),
            c.w - 2 * PAD.x,
            c.size,
          ),
        ) +
        2 * PAD.y
      const h = Math.max(words, field.scrollHeight)
      field.style.height = `${h}px`
      el.style.height = `${top + h}px`
      if (isWords(c)) this.makeRoom([{ ...c, text: field.value }])
    }
    grow()
    field.addEventListener('input', () => (grow(), this.ask()))
    field.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if ((e as KeyboardEvent).isComposing) return
      const { key, metaKey, ctrlKey } = e as KeyboardEvent
      if (key === 'Escape' || (key === 'Enter' && (title || under || c.type === 'task' || metaKey || ctrlKey))) {
        e.preventDefault()
        this.finish()
        this.stage.focus()
      } else if (c.type === 'note') pressed(e as KeyboardEvent, field as HTMLTextAreaElement)
    })
    if (c.type === 'note')
      field.addEventListener('paste', (e) => pasted(e as ClipboardEvent, field as HTMLTextAreaElement))
    field.addEventListener('blur', () => this.field === field && this.finish())
    field.focus({ preventScroll: true })
    if (title) field.select()
    else field.setSelectionRange(field.value.length, field.value.length)
    this.onChange()
  }

  private editTable(c: Card) {
    const el = this.nodes.get(c.id)?.el
    if (!el) return
    const done = () => {
      if (this.writing !== c.id) return
      this.finish()
      this.stage.focus()
    }
    const grid = gridOf(c.text, c.w, (h) => (el.style.height = `${h}px`), done)
    this.field = grid.el
    this.written = grid.text
    el.classList.add('writing')
    el.append(grid.el)
    const first = grid.el.querySelector('textarea')!
    first.focus({ preventScroll: true })
    first.select()
    this.onChange()
  }

  /** Keeps what was written. A note left empty goes away. */
  finish() {
    const { field, writing } = this
    if (!field || !writing) return
    this.field = this.writing = null
    this.letGo()
    const text = this.written()
    field.remove()
    const n = this.nodes.get(writing)
    n?.el.remove()
    this.nodes.delete(writing)
    const c = this.card(writing)
    if (c) this.keep(c, text)
    this.repaint()
    this.onChange()
  }

  /** Keeps what is written so far, and goes on writing: the page may be gone in a moment. */
  private save = () => {
    const c = this.field && this.writing && this.card(this.writing)
    if (!c || isEmpty(this.written()) || this.written() === this.before) return
    this.keep(c, this.written())
    this.before = this.written()
    this.fresh = true // what follows is the same step
  }

  private keep(c: Card, written: string) {
    let text = written.trimEnd().slice(0, 100_000)
    if (text === this.before.trimEnd() && !isEmpty(text)) return // and what someone else wrote meanwhile stays
    this.store.edit((d) => {
      if (hasPicture(c)) return d.card(c.id, { caption: text.trim().slice(0, 2000) })
      if (isEmpty(text)) {
        if (c.type === 'note' || c.type === 'table' || (c.type === 'task' && !c.task)) d.card(c.id, { gone: true })
      } else if (c.type === 'wall') d.wall(c.to, { title: text.trim() })
      else if (c.type === 'task') d.card(c.id, { text: text.replace(/\s+/g, ' ').trim().slice(0, 500) })
      else {
        if (c.type === 'note' || c.type === 'table') text = merge(this.before.trimEnd(), text, c.text.trimEnd())
        d.card(c.id, { text })
      }
    }, this.fresh)
  }

  setPen(on: boolean) {
    this.finish()
    this.pen = on
    this.stage.classList.toggle('pen', on)
    this.tool.rub = false
    // What was drawn is one thing to move.
    this.select(on ? [] : this.lately.filter((id) => this.card(id)))
    this.lately = []
  }

  /** Takes another colour, line or the rubber; for drawings that are selected, the colour is theirs. */
  take(tool: Partial<Board['tool']>) {
    this.tool = { ...this.tool, rub: false, ...tool }
    this.onChange()
  }
  ink(color: string) {
    if (this.fixed) return
    this.store.edit((d) => this.free.forEach((c) => c.type === 'ink' && d.card(c.id, { color })))
  }

  setFound(ids: Set<string> | null) {
    this.finish()
    this.found = ids
    this.ask()
    if (ids?.size) {
      const cards = this.cards.filter((c) => ids.has(c.id) && c.type !== 'zone')
      if (cards.length) void this.fitTo(bounds(cards.map(rectOf)), 1.1)
    }
  }

  setPast(past: Source | null) {
    this.finish()
    const moving = !!past && !!this.past
    const change = () => {
      this.past = past
      if (this.selected.size) this.select([])
      this.repaint()
    }
    if (moving || !past) this.glide(change)
    else change()
  }

  hold(space: boolean) {
    this.space = space
    this.stage.classList.toggle('grab', space)
  }

  // Pointers

  /** The card under a point. A zone is taken by its title, or anywhere once it is selected. */
  private cardAt(p: Point): Card | undefined {
    for (const c of this.in({ ...p, w: 0, h: 0 }).reverse()) {
      const r = this.rect(c)
      // What a drawing goes around can be pressed.
      if (c.type === 'ink' && !this.selected.has(c.id) && !passes(c, p, 9 / this.cam.z)) continue
      if (c.type !== 'zone' || p.y < r.y + TITLE || this.selected.has(c.id)) return c
    }
    return undefined
  }

  /** The drawings at a point, for the rubber. */
  private rubbed(p: Point, gone: Set<string>) {
    const r = 7 / this.cam.z
    for (const c of this.near.in({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r }))
      if (c.type === 'ink' && !c.locked && passes(c, p, r)) gone.add(c.id)
    return gone
  }

  private here(e: { clientX: number; clientY: number }): Point {
    return { x: e.clientX - this.corner.x, y: e.clientY - this.corner.y }
  }
  /** Where on the wall something was dropped. */
  spot(e: { clientX: number; clientY: number }): Point {
    return this.at(this.here(e))
  }

  /** Where what is added goes, when it was asked for at a place. */
  aim: Point | undefined
  /** Asked what can be done at a point of the window, with what is there selected, or the place on the wall when nothing is. */
  onMenu: (at: Point, free?: Point) => void = () => {}
  private holding = 0

  private context = (e: MouseEvent) => {
    const target = e.target as Element
    if (this.cropping || this.pen || (this.field && this.field.contains(target))) return
    e.preventDefault()
    // A finger that stays is told apart by the board itself, as not every phone says so, but on what a tap does something to.
    if ((e as PointerEvent).pointerType !== 'touch' || target.closest('a, [data-tick]'))
      this.menuAt(this.here(e), { x: e.clientX, y: e.clientY })
  }

  private menuAt(p: Point, at: Point) {
    this.finish()
    const w = this.at(p)
    const c = this.cardAt(w)
    if (c && !this.selected.has(c.id)) this.select([c.id])
    else if (!c) this.pick(w)
    this.onMenu(at, c || this.line ? undefined : w)
  }

  /** A finger that stays where it is asks for the menu. */
  private stay(e: PointerEvent) {
    clearTimeout(this.holding)
    const p = this.here(e)
    const at = { x: e.clientX, y: e.clientY }
    this.holding = window.setTimeout(() => {
      const { drag } = this
      if (!drag || drag.moved || (drag.kind !== 'pan' && drag.kind !== 'move')) return
      this.drag = null
      this.pointers.delete(e.pointerId)
      this.lastTap.at = 0
      navigator.vibrate?.(8)
      this.menuAt(p, at)
    }, 480)
  }

  private down = (e: PointerEvent) => {
    const target = e.target as Element
    this.aim = undefined
    clearTimeout(this.holding)
    if (this.cropping) this.endCrop(true)
    if (this.field && (target === this.field || this.field.contains(target))) return
    this.finish()
    const p = this.here(e)
    this.pointers.set(e.pointerId, p)
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()] as [Point, Point]
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mid: middle(a, b) }
      this.drag = null
      this.shown.clear()
      this.guides = []
      return
    }
    if (this.pointers.size > 2) return
    const w = this.at(p)
    const touch = e.pointerType === 'touch'
    if (e.pointerType === 'pen') this.stylus = true
    const pan = (tap: boolean): Drag => ({ kind: 'pan', from: p, cam: this.cam, moved: false, tap })
    if (e.button === 1 || this.space || this.past) this.drag = pan(false)
    else if (this.readonly && !e.button && !target.closest('a')) this.drag = pan(true)
    else if (e.button) return void this.pointers.delete(e.pointerId)
    else if (this.pen && touch && this.stylus) this.drag = pan(false)
    else if (this.pen && this.tool.rub)
      this.drag = { kind: 'rub', from: w, gone: this.rubbed(w, new Set()), moved: false }
    else if (this.pen) this.drag = { kind: 'pen', points: [w], moved: false }
    else if (this.sizer.contains(target) && this.chosen[0])
      this.drag = { kind: 'size', from: w, card: this.chosen[0], rect: rectOf(this.chosen[0]), moved: false }
    else if (this.liner.contains(target) && this.chosen[0])
      this.drag = { kind: 'line', from: this.chosen[0].id, to: w, moved: false }
    else if (target.closest('a, [data-tick]')) return void this.pointers.delete(e.pointerId)
    else {
      const c = this.cardAt(w)
      // A finger moves the wall, and the cards that it has selected with a tap.
      if (touch && !(c && this.selected.has(c.id))) this.drag = pan(true)
      else if (c && !(c.locked && !e.shiftKey)) {
        if (e.shiftKey) {
          const next = new Set(this.selected)
          if (!next.delete(c.id)) next.add(c.id)
          this.select(next)
        } else if (!this.selected.has(c.id)) this.select([c.id])
        this.drag = { kind: 'move', from: w, cards: this.carried(this.free), moved: false }
      } else {
        this.drag = {
          kind: 'lasso',
          from: w,
          to: w,
          keep: e.shiftKey ? new Set(this.selected) : new Set(),
          moved: false,
        }
        // What is locked is selected by a press; dragging over it is as over the wall.
        if (c) this.select([c.id])
        else if (!e.shiftKey) this.pick(w)
      }
    }
    if (touch) this.stay(e)
    this.flight++
    this.stage.setPointerCapture(e.pointerId)
    this.stage.classList.toggle('grabbing', this.drag.kind === 'pan')
  }

  /** Selects the line under a point, or nothing. */
  private pick(w: Point) {
    const rect = (id: string) => {
      const c = this.card(id)
      return c && this.rect(c)
    }
    const l = lineAt(this.source.lines(this.wall), rect, w, 9 / this.cam.z)
    this.select([])
    this.line = l?.id ?? null
    this.onChange()
  }

  private move = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return
    const p = this.here(e)
    this.pointers.set(e.pointerId, p)
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()] as [Point, Point]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = middle(a, b)
      const { cam, pinch } = this
      this.cam = { ...cam, x: cam.x + mid.x - pinch.mid.x, y: cam.y + mid.y - pinch.mid.y }
      this.pinch = { d, mid }
      return this.zoomAt(mid, d / pinch.d)
    }
    const { drag } = this
    if (!drag) return
    const w = this.at(p)
    if (!drag.moved && drag.kind !== 'pen' && drag.kind !== 'rub') {
      const from =
        drag.kind === 'pan'
          ? drag.from
          : drag.kind === 'line'
            ? undefined
            : { x: drag.from.x * this.cam.z + this.cam.x, y: drag.from.y * this.cam.z + this.cam.y }
      if (from && Math.hypot(p.x - from.x, p.y - from.y) < 5) return
    }
    drag.moved = true
    clearTimeout(this.holding)
    if (drag.kind !== 'pan' && drag.kind !== 'pen' && drag.kind !== 'rub') this.held = { p, free: e.altKey }
    if (drag.kind === 'pan') {
      this.trace = [...this.trace.filter((o) => e.timeStamp - o.at < 90), { at: e.timeStamp, p }]
      return this.look({ ...drag.cam, x: drag.cam.x + p.x - drag.from.x, y: drag.cam.y + p.y - drag.from.y })
    }
    if (drag.kind === 'rub') {
      for (const q of e.getCoalescedEvents?.() ?? [e]) this.rubbed(this.at(this.here(q)), drag.gone)
    } else if (drag.kind === 'pen' && e.shiftKey) {
      // With Shift, a straight line.
      drag.points = [drag.points[0]!, middle(drag.points[0]!, w), w]
    } else if (drag.kind === 'pen') {
      // The browser gathers what moved between two frames; a drawing needs all of it.
      const all = e.getCoalescedEvents?.() ?? []
      for (const q of all.length ? all : [e]) drag.points.push(this.at(this.here(q)))
    } else {
      this.pull(drag, w, e.altKey)
      this.setBeside(drag.kind === 'move' && this.isBeside(e))
    }
    if (this.isUnder(drag)) this.ask()
    else this.askToMove()
  }

  /** What is dragged follows the pointer. */
  private pull(drag: Drag, w: Point, free: boolean) {
    if (drag.kind === 'lasso') {
      drag.to = w
      const r = between(drag.from, w)
      this.selected = new Set(drag.keep)
      for (const c of this.near.in(r)) {
        if (c.locked) continue
        const q = rectOf(c)
        const whole = q.x > r.x && q.y > r.y && q.x + q.w < r.x + r.w && q.y + q.h < r.y + r.h
        if (c.type === 'zone' ? whole : meets(q, r)) this.selected.add(c.id)
      }
    } else if (drag.kind === 'line') {
      drag.to = w
      const c = this.cardAt(w)
      drag.over = c && c.id !== drag.from && c.type !== 'zone' ? c : undefined
    } else if (drag.kind === 'size') {
      this.shown.set(drag.card.id, resized(drag.card, drag.rect, w.x - drag.from.x, w.y - drag.from.y))
      const r = this.shown.get(drag.card.id)!
      if (isColumn(drag.card)) this.makeRoom([{ ...drag.card, w: Math.round(r.w) }], true)
    } else if (drag.kind === 'move') this.carry(drag, w, free)
  }

  /** Whether something on the canvas under the cards moves too: a section, a line, or a card that is painted. */
  private isUnder(drag: Drag): boolean {
    if (drag.kind === 'pen' || drag.kind === 'line') return false
    if (this.far || (drag.kind !== 'move' && drag.kind !== 'size')) return true
    const cards = drag.kind === 'move' ? drag.cards : [drag.card]
    const ids = new Set(cards.map((c) => c.id))
    return cards.some((c) => c.type === 'zone') || this.live.lines(this.wall).some((l) => ids.has(l.a) || ids.has(l.b))
  }

  /** Near the edge of the window the wall moves on under what is dragged. */
  private drift() {
    const { held, drag, view } = this
    if (!held || !drag?.moved || this.beside) return
    const reach = 44
    const push = (v: number, size: number) =>
      v < reach ? Math.min(1, (reach - v) / reach) : v > size - reach ? -Math.min(1, (v - size + reach) / reach) : 0
    const [dx, dy] = [push(held.p.x, view.w) * 14, push(held.p.y, view.h) * 14]
    if (!dx && !dy) return
    this.cam = { ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy }
    this.onLook()
    this.settle()
    this.pull(drag, this.at(held.p), held.free)
    this.ask()
  }

  private carry(drag: Extract<Drag, { kind: 'move' }>, w: Point, free: boolean) {
    let [dx, dy] = [w.x - drag.from.x, w.y - drag.from.y]
    this.guides = []
    const loose = !drag.cards.some((c) => c.type === 'zone')
    // Over the card of another wall they go on that wall, but with Alt, which lays them over it.
    drag.into = free ? undefined : this.doorAt(w, drag.cards)
    const into = loose && !drag.into && drag.cards.some(inOrder) ? columnOf(this.near.zones, w) : undefined
    if (!into && !drag.into && !free && this.cam.z > 0.2) {
      const mine = new Set(drag.cards.map((c) => c.id))
      const seen = this.window
      const others = this.near.in(seen).filter((c) => !mine.has(c.id))
      const box = bounds(drag.cards.map(rectOf))
      const s = snap({ ...box, x: box.x + dx, y: box.y + dy }, others.map(rectOf), 7 / this.cam.z)
      dx += s.dx
      dy += s.dy
      this.guides = s.guides
    }
    const width = into && into.w - 2 * EDGE
    drag.lands = drag.cards.map((c) => {
      const r = rectOf(c)
      let now = { ...r, x: r.x + dx, y: r.y + dy }
      const wide = inOrder(c) ? width : undefined
      const shaped = loose && !!c.h && c.type !== 'palette'
      if (shaped && (wide || this.sizes.has(c.id))) {
        const aim = (wide ?? r.w) / r.w
        const k = this.sizes.get(c.id) ?? 1
        // It gets smaller around the pointer that holds it.
        now = { x: w.x - (w.x - now.x) * k, y: w.y - (w.y - now.y) * k, w: r.w * k, h: r.h * k }
        if (k !== aim || aim !== 1) this.sizes.set(c.id, k)
        else this.sizes.delete(c.id)
      }
      this.shown.set(c.id, now)
      if (!into || !wide) return { ...c, x: c.x + dx, y: c.y + dy }
      const h = shaped ? Math.round((c.h * wide) / r.w) : c.h
      const tall = rectOf({ ...c, w: wide, h }).h
      const mid = clamp(now.y + now.h / 2, into.y + 1, into.y + into.h - 1)
      return { ...c, x: into.x + EDGE, w: wide, h, y: mid - tall / 2 }
    })
    this.makeRoom(drag.lands)
  }

  private doorAt(w: Point, cards: Card[]): Card | undefined {
    const mine = new Set(cards.map((c) => c.id))
    const over = this.near
      .in({ ...w, w: 1, h: 1 })
      .filter((c) => c.type !== 'zone' && !mine.has(c.id) && holds(this.rect(c), w))
      .sort((a, b) => b.z - a.z)[0]
    if (over?.type !== 'wall' || cards.some((c) => c.type === 'wall' && this.store.trail(over.to).includes(c.to)))
      return undefined
    // In a column the edges of a wall's card are for the order.
    const r = this.rect(over)
    if (columnOf(this.near.zones, over) && Math.abs(w.y - r.y - r.h / 2) > r.h / 4) return undefined
    return over
  }

  /** Shows what the columns would be if these cards were as given: the others go there, a place waits for these. */
  private makeRoom(cards: Card[], atOnce = false) {
    this.slots = []
    if (!this.near.zones.some(isColumn)) return
    const all = this.live.cards(this.wall)
    const held = new Set(cards.map((c) => c.id))
    const whole = cards.some(isColumn)
    const next = settled(all, new Map(cards.map((c) => [c.id, c])))
    const aims = new Map<string, Rect>()
    for (const [id, c] of next) {
      if (atOnce) this.shown.set(id, rectOf(c))
      else if (!held.has(id)) aims.set(id, rectOf(c))
      else if (c.type !== 'zone' && !whole && this.drag) this.slots.push(rectOf(c))
    }
    if (atOnce) return
    // Those that made room before, and need not any more, go back.
    for (const id of this.aims.keys()) {
      const c = !aims.has(id) && !held.has(id) && this.card(id)
      if (c) aims.set(id, rectOf(c))
    }
    for (const [id, to] of aims) {
      const c = this.card(id)
      if (c && !this.shown.has(id) && same(rectOf(c), to)) aims.delete(id)
    }
    this.aims = aims
    this.ask()
  }

  /** One frame of the way there. */
  private approach() {
    const now = performance.now()
    const k = still() ? 1 : 1 - Math.exp(-Math.min(34, now - this.aimed) / 55)
    this.aimed = now
    let moving = false
    const { drag, held } = this
    if (this.sizes.size && drag?.kind === 'move' && held) {
      const into = columnOf(this.near.zones, this.at(held.p))
      for (const c of drag.cards) {
        const size = this.sizes.get(c.id)
        if (size === undefined) continue
        const aim = into && inOrder(c) ? (into.w - 2 * EDGE) / c.w : 1
        if (size === aim) continue
        this.sizes.set(c.id, Math.abs(aim - size) < 0.004 ? aim : size + (aim - size) * k)
        moving = true
      }
      if (moving) this.carry(drag, this.at(held.p), held.free)
    }
    for (const [id, to] of this.aims) {
      const c = this.card(id)
      const from = this.shown.get(id) ?? (c && rectOf(c))
      if (!from) continue
      const mix = (a: number, b: number) => (Math.abs(b - a) < 0.4 ? b : a + (b - a) * k)
      const next = { x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h) }
      this.shown.set(id, next)
      if (!same(next, to)) moving = true
    }
    this.painted = null
    if (moving) this.askToMove()
  }

  /** What made room is where it should be, or goes back. */
  private letGo() {
    this.sizes.clear()
    this.held = null
    this.aims.clear()
    this.slots = []
    this.shown.clear()
  }

  private cancel = (e: PointerEvent) => {
    this.setBeside(false)
    clearTimeout(this.holding)
    this.pointers.delete(e.pointerId)
    this.pinch = null
    this.drag = null
    this.letGo()
    this.guides = []
    this.stage.classList.remove('grabbing')
    this.ask()
  }

  private up = (e: PointerEvent) => {
    clearTimeout(this.holding)
    if (!this.pointers.delete(e.pointerId)) return
    if (this.pinch) {
      if (!this.pointers.size) this.pinch = null
      return
    }
    const { drag } = this
    this.drag = null
    this.guides = []
    this.stage.classList.remove('grabbing')
    if (!drag) return
    const p = this.here(e)
    if (!drag.moved) this.tap(drag, p, e.timeStamp)
    else {
      this.lastTap.at = 0
      if (drag.kind === 'pan' && e.pointerType !== 'mouse') this.coast(e.timeStamp)
      if (this.beside && drag.kind === 'move') {
        this.letGo()
        this.aside(drag.cards)
      } else this.drop(drag)
      this.setBeside(false)
    }
    this.ask()
    this.onChange()
  }

  /** The wall goes on as fast as the finger that left it, slower and slower. */
  private coast(now: number) {
    const [first, last] = [this.trace[0], this.trace.at(-1)]
    this.trace = []
    if (!first || !last || now - last.at > 60 || last.at - first.at < 10 || still()) return
    const ms = last.at - first.at
    const speed = { x: (last.p.x - first.p.x) / ms, y: (last.p.y - first.p.y) / ms }
    if (Math.hypot(speed.x, speed.y) < 0.15) return
    const flight = ++this.flight
    let before = performance.now()
    const step = (at: number) => {
      if (flight !== this.flight) return
      const took = clamp(at - before, 0, 50)
      before = at
      this.look({ ...this.cam, x: this.cam.x + speed.x * took, y: this.cam.y + speed.y * took })
      const less = Math.exp(-took / 325)
      speed.x *= less
      speed.y *= less
      if (Math.hypot(speed.x, speed.y) > 0.02) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  private tap(drag: Drag, p: Point, at: number) {
    const again = at - this.lastTap.at < 380 && Math.hypot(p.x - this.lastTap.p.x, p.y - this.lastTap.p.y) < 14
    this.lastTap = { at: again ? 0 : at, p }
    if (
      drag.kind === 'pen' ||
      drag.kind === 'rub' ||
      drag.kind === 'size' ||
      drag.kind === 'line' ||
      (this.past && !again)
    )
      return
    const w = this.at(p)
    const c = this.cardAt(w)
    if (again) return this.twice(c, w)
    if (drag.kind === 'pan' && drag.tap) {
      if (c) this.select([c.id])
      else this.pick(w)
    } else if (drag.kind === 'move' && c && this.selected.size > 1 && this.selected.has(c.id)) this.select([c.id])
  }

  /** Twice on a card opens it: its words, the wall behind it, the picture up close. Twice on the wall writes there. */
  private twice(c: Card | undefined, w: Point) {
    if (this.past) return
    if (!c) return this.readonly ? undefined : this.write('note', w)
    if (c.type === 'wall') return void this.visit(c.to)
    if (c.type === 'file') return this.onOpen(c)
    if (c.type === 'image') return this.onPicture(c)
    this.edit(c.id)
  }

  // Cropping

  /** Shows the whole of the picture selected, to choose the part that stays. */
  crop() {
    const [c] = this.chosen
    if (this.fixed || c?.type !== 'image' || c.locked) return
    this.finish()
    this.cropping = new Cropper(c, this.pictures.url(c.picture), () => this.cam.z)
    this.world.append(this.cropping.el)
    this.cropFrom = this.cam
    void this.fitTo(this.cropping.rect, 6)
    this.ask()
    this.onChange()
  }

  endCrop(keep: boolean) {
    const { cropping } = this
    if (!cropping) return
    this.cropping = null
    cropping.el.remove()
    if (keep) this.store.edit((d) => d.card(cropping.card.id, cropping.now))
    if (this.cropFrom) void this.fly(this.cropFrom, 350)
    this.stage.focus()
    this.ask()
    this.onChange()
  }

  /** Where a card is in the window, if it is in sight. */
  onScreen(id: string): Rect | null {
    const c = this.card(id)
    if (!c) return null
    const { cam, view } = this
    const all = this.stage.getBoundingClientRect()
    const r = { x: c.x * cam.z + cam.x, y: c.y * cam.z + cam.y, w: c.w * cam.z, h: c.h * cam.z }
    return meets(r, { x: 0, y: 0, w: view.w, h: view.h }) ? { ...r, x: r.x + all.x, y: r.y + all.y } : null
  }

  private drop(drag: Drag) {
    const shown = new Map(this.shown)
    if (drag.kind !== 'move') this.letGo()
    switch (drag.kind) {
      case 'move': {
        const { top } = this
        const mine = new Set(drag.cards.map((c) => c.id))
        const { near } = this
        if (drag.into) {
          const { to } = drag.into
          const n = this.send(to, drag.cards)
          if (n) this.onSent(n, to)
          return
        }
        const put = () =>
          this.store.edit((d) => {
            for (const c of drag.lands ?? []) {
              const r = rectOf(c)
              // What is put on another card lies on top of it.
              const over =
                c.type !== 'zone' && near.in(r).some((o) => !mine.has(o.id) && o.type !== 'zone' && o.z >= c.z)
              d.card(c.id, { x: Math.round(r.x), y: Math.round(r.y), w: c.w, h: c.h, ...(over ? { z: top + 1 } : {}) })
            }
          })
        this.glide(put, 220)
        return
      }
      case 'size': {
        const r = shown.get(drag.card.id)
        if (r)
          this.store.edit((d) =>
            d.card(drag.card.id, {
              w: Math.round(r.w),
              ...(drag.card.h
                ? { h: Math.round(hasPicture(drag.card) ? (drag.card.h * r.w) / drag.card.w : r.h) }
                : {}),
            }),
          )
        return
      }
      case 'line': {
        const { from, over, to } = drag
        if (over) {
          const there = this.live.lines(this.wall).some((l) => l.a === from && l.b === over.id)
          if (!there) this.store.edit((d) => d.add('line', { wall: this.wall, a: from, b: over.id }))
          return
        }
        // Let go over the wall, a new note is at the end of the line.
        const a = this.card(from)
        if (!a || distanceTo(this.rect(a), to) < 40) return
        let id = ''
        this.store.edit((d) => {
          id = d.add('card', {
            type: 'note',
            wall: this.wall,
            w: 260,
            x: Math.round(to.x),
            y: Math.round(to.y - 24),
            z: this.top + 1,
          })
          d.add('line', { wall: this.wall, a: from, b: id })
        })
        this.select([id])
        this.edit(id, true)
        return
      }
      case 'rub':
        if (drag.gone.size) this.store.edit((d) => drag.gone.forEach((id) => d.card(id, { gone: true })))
        return
      case 'pen': {
        drag.points = thinned(drag.points, 1.5 / this.cam.z)
        if (drag.points.length < 3) return
        const r = bounds(drag.points.map((q) => ({ ...q, w: 0, h: 0 })))
        const [w, h] = [Math.max(8, Math.round(r.w)), Math.max(8, Math.round(r.h))]
        const path = smooth(drag.points.map((q) => ({ x: q.x - r.x, y: q.y - r.y })))
        this.store.edit((d) => {
          const id = d.add('card', {
            type: 'ink',
            color: this.tool.color,
            stroke: this.tool.stroke,
            wall: this.wall,
            x: Math.round(r.x),
            y: Math.round(r.y),
            w,
            h,
            size: `${w} ${h}`,
            path,
            z: this.top + 1,
          })
          this.lately.push(id)
        })
      }
    }
  }

  private wheel = (e: WheelEvent) => {
    e.preventDefault()
    const p = this.here(e)
    const k = e.deltaMode ? 16 : 1
    if (e.ctrlKey || e.metaKey) return this.zoomAt(p, Math.exp(-clamp(e.deltaY * k, -60, 60) * 0.011))
    this.flight++
    const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY * k, 0] : [e.deltaX * k, e.deltaY * k]
    this.look({ ...this.cam, x: this.cam.x - dx, y: this.cam.y - dy })
  }

  /** A pinch on the trackpad of a Mac in Safari, which tells it in events of its own. On iOS the same events come with the
   * fingers, which move() follows already; there this only keeps the page from being zoomed. */
  private pinched = 1
  private gesture = (e: Event) => {
    e.preventDefault()
    const { scale, clientX, clientY } = e as Event & { scale: number; clientX: number; clientY: number }
    if (e.type === 'gesturechange' && !this.pointers.size && scale > 0)
      this.zoomAt(this.here({ clientX, clientY }), scale / this.pinched)
    this.pinched = e.type === 'gesturechange' ? scale : 1
  }

  /** Ticks a box in a note. */
  tick(card: string, source: number) {
    const c = this.live.cards(this.wall).find((o) => o.id === card)
    if (c && !this.fixed)
      this.store.edit((d) => d.card(card, c.type === 'task' ? { done: !c.done } : { text: toggleLine(c.text, source) }))
  }

  /** Names the line selected. */
  nameLine(text: string) {
    const { line } = this
    if (line) this.store.edit((d) => d.line(line, { text: text.trim() }))
  }
  /** How the line selected looks. */
  drawLine(look: Partial<Pick<Line, 'color' | 'style' | 'ends'>>) {
    const { line } = this
    if (line && !this.fixed) this.store.edit((d) => d.line(line, look))
  }
  /** The line selected goes the other way. */
  turnLine() {
    const l = this.lineNow
    if (l && !this.fixed) this.store.edit((d) => d.line(l.id, { a: l.b, b: l.a }))
  }
  get lineNow(): Line | undefined {
    return this.line ? this.source.lines(this.wall).find((l) => l.id === this.line) : undefined
  }
  /** Where on the screen the line selected has its name. */
  get lineSpot(): Point | undefined {
    const l = this.lineNow
    const [a, b] = l ? [this.card(l.a), this.card(l.b)] : []
    if (!a || !b) return undefined
    const { mid } = curve(rectOf(a), rectOf(b))
    return { x: mid.x * this.cam.z + this.cam.x, y: mid.y * this.cam.z + this.cam.y }
  }

  /** For the speed test: how many cards are elements now, and whether they are painted instead. */
  get drawn() {
    return { elements: this.nodes.size, far: this.far }
  }
}

function handle(name: string): HTMLElement {
  const el = document.createElement('div')
  el.className = `handle ${name}`
  el.hidden = true
  return el
}

const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
const within = (a: Rect, b: Rect) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
/** A card comes, or goes: `add` keeps the place it has on the wall. */
async function grow(el: HTMLElement, comes: boolean) {
  const how = { duration: comes ? 190 : 130, easing: comes ? 'cubic-bezier(0.2, 0.8, 0.2, 1)' : 'ease-in' }
  const [from, to] = comes ? ['scale(0.94)', 'scale(1)'] : ['scale(1)', 'scale(0.94)']
  el.animate?.({ transform: [from, to] }, { ...how, composite: 'add' })
  await el.animate?.({ opacity: comes ? [0, 1] : [1, 0] }, how).finished
}
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const isEmpty = (text: string) => !text.replace(/^(# |- |\[.\] )/, '').trim()
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const between = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})
const distanceTo = (r: Rect, p: Point) =>
  Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.w), Math.max(r.y - p.y, 0, p.y - r.y - r.h))

/** Pictures and drawings keep their shape; text finds its own height. */
function resized(c: Card, r: Rect, dx: number, dy: number): Rect {
  const w = Math.max(c.type === 'ink' ? 16 : 90, r.w + dx)
  if (c.type === 'ink' || hasPicture(c)) return { ...r, w, h: rectOf({ ...c, w: Math.round(w), h: (c.h * w) / c.w }).h }
  if (isColumn(c)) return { ...r, w: Math.max(180, w) }
  if (!c.h) return { ...r, w, h: rectOf({ ...c, w: Math.round(w) }).h }
  return { ...r, w, h: Math.max(c.type === 'wall' ? HEAD + 60 : 70, r.h + dy) }
}

const INSIDE = [
  'type',
  'text',
  'color',
  'picture',
  'original',
  'colors',
  'crop',
  'caption',
  'url',
  'to',
  'path',
  'stroke',
  'size',
  'w',
  'done',
  'due',
  'file',
] as const
const differs = (a: Card, b: Card) => INSIDE.some((k) => a[k] !== b[k])
