/** Colours as people see them: OKLCH, for finding and ordering by colour. */
export interface LCH {
  l: number
  c: number
  h: number
}

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

export function lch(hex: string): LCH {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 > 0.04045 ? ((v / 255 + 0.055) / 1.055) ** 2.4 : v / 255 / 12.92)) as [
    number,
    number,
    number,
  ]
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0815 * b)
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b)
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b)
  const x = 1.978 * l - 2.4286 * m + 0.4506 * s
  const y = 0.0259 * l + 0.7828 * m - 0.8087 * s
  return {
    l: 0.2105 * l + 0.7936 * m - 0.0041 * s,
    c: Math.hypot(x, y),
    h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
  }
}

export const isDark = (hex: string) => {
  const [r, g, b] = rgb(hex)
  return r * 0.3 + g * 0.59 + b * 0.11 < 140
}

/** Whether a picture or palette with these colours, the main one first, is of the colour looked for. */
export function isNear(colors: string[], wanted: string): boolean {
  const a = lch(wanted)
  return colors.slice(0, 3).some((color) => {
    const b = lch(color)
    const turn = Math.abs(((a.h - b.h + 540) % 360) - 180)
    return a.c < 0.035
      ? b.c < 0.045 && Math.abs(a.l - b.l) < 0.15
      : turn < 26 && b.c > a.c * 0.45 && Math.abs(a.l - b.l) < 0.2
  })
}

/** Where something belongs in a row of all colours: the hues from red on, then the greys, then what has none. */
export function hueOf(colors: string[]): number {
  if (!colors[0]) return 999
  const c = lch(colors[0])
  return c.c < 0.03 ? 400 + c.l : (c.h + 350) % 360
}

/** The up to five colours that stand out in a picture, from its pixels (RGBA). */
export function standOut(pixels: Uint8ClampedArray): string[] {
  const bins = new Map<number, [n: number, r: number, g: number, b: number]>()
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 128) continue
    const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
    const bin = bins.get(key) ?? [0, 0, 0, 0]
    bins.set(key, [bin[0] + 1, bin[1] + r, bin[2] + g, bin[3] + b])
  }
  const weigh = ([n, r, g, b]: [number, number, number, number]) =>
    Math.sqrt(n) * (0.25 + (Math.max(r, g, b) - Math.min(r, g, b)) / n / 255)
  const found: number[][] = []
  for (const [n, ...sums] of [...bins.values()].sort((a, b) => weigh(b) - weigh(a))) {
    const c = sums.map((v) => Math.round(v / n))
    if (found.every((o) => o.reduce((sum, v, i) => sum + (v - c[i]!) ** 2, 0) > 2600)) found.push(c)
    if (found.length === 5) break
  }
  return found.map((c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''))
}
