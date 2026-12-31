/** The device's hybrid clock: milliseconds, a counter for what happens in the same one, and the device. As text, the order
 * of two stamps is the order in time, on every device (the server checks the shape: internal/server/walls.go). */
export class Clock {
  private last = 0
  private count = 0
  /** How far the server's clock is from this device's. */
  offset = 0

  constructor(
    private readonly device: string,
    private readonly now: () => number = Date.now,
  ) {}

  stamp(): string {
    const at = this.now() + this.offset
    if (at > this.last) {
      this.last = at
      this.count = 0
    } else if (++this.count > 0xffff) {
      this.last++
      this.count = 0
    }
    return `${String(this.last).padStart(13, '0')}-${this.count.toString(16).padStart(4, '0')}-${this.device}`
  }

  /** After seeing another device's stamp, the next one here is later, whatever this clock says. */
  see(stamp: string) {
    const at = Number(stamp.slice(0, 13))
    if (at > this.last) {
      this.last = at
      this.count = 0xffff & parseInt(stamp.slice(14, 18), 16)
    }
  }

  /** The server says what time it is: stamps from the future are forgotten. */
  correct(server: number) {
    this.offset = server - this.now()
    if (this.last > server) this.last = server
  }
}

export const timeOf = (stamp: string) => Number(stamp.slice(0, 13))

/** A random name for a thing, a change or a device. */
export function newID(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
}
