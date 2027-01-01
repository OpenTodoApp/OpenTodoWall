import { ICONS, type IconName } from './icons'

/** What a wall is known by at a glance: a symbol on a colour. Both are kept by name; the names stay what they are. */
export const BADGES = {
  red: ['#f2686c', '#dc3f45'],
  orange: ['#f79b57', '#e5762a'],
  yellow: ['#eebd3d', '#cf9412'],
  green: ['#2fb984', '#0c9463'],
  teal: ['#2bb3c0', '#0b8b9a'],
  blue: ['#5c96f4', '#2f6fe0'],
  purple: ['#987bef', '#7150d8'],
  pink: ['#e673b5', '#cb4493'],
  grey: ['#8692a6', '#616d82'],
} as const
export type BadgeColour = keyof typeof BADGES

export const SIGNS = [
  'wall',
  'home',
  'heart',
  'star',
  'flag',
  'bulb',
  'camera',
  'palette',
  'film',
  'music',
  'book',
  'pen',
  'code',
  'chart',
  'task',
  'plane',
  'place',
  'leaf',
  'sun',
  'coffee',
  'bag',
  'gift',
  'shirt',
  'person',
] as const satisfies IconName[]

export interface Badge {
  sign: (typeof SIGNS)[number]
  colour: BadgeColour
}

const OWN = Object.keys(BADGES).slice(0, 8) as BadgeColour[]

/** The badge of a wall. One that nobody chose a colour for has its own all the same, the same on every device. */
export function badgeOf(wall: { id: string; icon: string; color: string } | undefined): Badge {
  if (!wall) return { sign: 'wall', colour: 'grey' }
  let n = 0
  for (const ch of wall.id) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  return {
    sign: SIGNS.find((s) => s === wall.icon) ?? 'wall',
    colour: Object.hasOwn(BADGES, wall.color) ? (wall.color as BadgeColour) : OWN[n % OWN.length]!,
  }
}

const shapes = new Map<string, Path2D>()
/** The same on a canvas, its corner at x, y. */
export function paintBadge(g: CanvasRenderingContext2D, { sign, colour }: Badge, x: number, y: number, size: number) {
  let shape = shapes.get(sign)
  if (!shape) shapes.set(sign, (shape = new Path2D(ICONS[sign])))
  g.save()
  g.translate(x, y)
  g.scale(size / 24, size / 24)
  const light = g.createLinearGradient(0, 0, 0, 24)
  light.addColorStop(0, BADGES[colour][0])
  light.addColorStop(1, BADGES[colour][1])
  g.fillStyle = light
  g.beginPath()
  g.roundRect(0, 0, 24, 24, 7)
  g.fill()
  g.translate(4.8, 4.8)
  g.scale(0.6, 0.6)
  g.strokeStyle = '#fff'
  g.lineWidth = 2.4
  g.lineCap = g.lineJoin = 'round'
  g.stroke(shape)
  g.restore()
}
