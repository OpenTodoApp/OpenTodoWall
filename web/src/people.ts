import type { API, Here, Onlooker } from './api'
import type { Board } from './board/Board'

/** The colour someone has while they are here: the same for everyone who sees them. */
export const colourOf = (id: string) =>
  `var(--who-${[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 6})`

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0]!.toUpperCase())
    .join('')

const EVERY = 90

/** Tells the others what is seen in this window and where it points. While nobody else is here it says only which wall. */
export class Presence {
  /** Someone else is here. */
  company = false
  presenting = false
  /** Whoever follows another shows nobody the way: two who follow each other would drift. */
  following = false
  private at: Here['at']
  private last = ''
  private timer: ReturnType<typeof setTimeout> | undefined
  private lastAt = 0
  private stops: (() => void)[] = []

  constructor(
    private readonly api: API,
    private readonly me: string,
    private readonly board: Board,
    stage: HTMLElement,
  ) {
    const point = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const { x, y } = board.spot(e)
      this.at = [Math.round(x), Math.round(y)]
      this.tell()
    }
    const leave = () => {
      this.at = undefined
      this.tell()
    }
    stage.addEventListener('pointermove', point)
    stage.addEventListener('pointerleave', leave)
    document.addEventListener('visibilitychange', leave)
    board.onLook = () => this.tell()
    this.stops.push(
      () => stage.removeEventListener('pointermove', point),
      () => stage.removeEventListener('pointerleave', leave),
      () => document.removeEventListener('visibilitychange', leave),
      () => (board.onLook = () => {}),
    )
  }

  stop() {
    clearTimeout(this.timer)
    for (const stop of this.stops) stop()
  }

  /** The server forgot where this window is: it says it again. */
  again() {
    this.last = ''
    this.tell()
  }

  tell() {
    this.timer ??= setTimeout(
      () => {
        this.timer = undefined
        this.lastAt = Date.now()
        const { x, y, w, h } = this.board.window
        const here: Here = { me: this.me, wall: document.visibilityState === 'visible' ? this.board.wall : '' }
        if (this.company && here.wall) {
          if (!this.following && w > 0) here.view = [x, y, w, h]
          if (this.at) here.at = this.at
          if (this.presenting) here.presenting = true
        }
        const now = JSON.stringify(here)
        if (now === this.last) return
        this.last = now
        this.api.here(here).catch(() => (this.last = ''))
      },
      Math.max(0, this.lastAt + EVERY - Date.now()),
    )
  }
}

export type Crowd = (Onlooker & { color: string })[]
export const crowdOf = (people: Onlooker[]): Crowd => people.map((p) => ({ ...p, color: colourOf(p.id) }))
