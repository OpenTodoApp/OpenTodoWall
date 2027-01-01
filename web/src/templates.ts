import { bounds, rectOf } from './board/geometry'
import { laidOut, planned, type Piece, type PlannedWall } from './bring/plan'
import { t } from './i18n'
import type { Badge } from './ui/badge'

/** How a kind of wall begins. The words are in i18n.ts: `lines` in the order the pieces use them. */
export type Shape = 'mood' | 'brief' | 'story' | 'ideas' | 'plan' | 'choice'
export interface Start {
  name: string
  lines: string[]
}

const zone = (key: string, text: string, x: number, y: number, w: number, h: number): Piece => ({
  key,
  type: 'zone',
  text,
  x,
  y,
  w,
  h,
})
const note = (key: string, text: string, x: number, y: number, w = 280, color = ''): Piece => ({
  key,
  type: 'note',
  text,
  x,
  y,
  w,
  color,
})
const big = (text: string, x: number, y: number, w: number): Piece => ({
  key: 'big',
  type: 'note',
  text: `# ${text}`,
  x,
  y,
  w,
  size: 'big',
})
/** Columns with their notes under each other; an even line is the name of a column, the next its notes, set apart by |. */
const columns = (lines: string[], y: number, papers: string[] = []) =>
  lines.flatMap((line, i): Piece[] => {
    const n = Math.floor(i / 2)
    if (i % 2 === 0) return [{ key: `c${n}`, type: 'zone', text: line, x: n * 338, y, w: 314 }]
    return line
      .split('|')
      .map((text, k) => ({ key: `c${n}-${k}`, column: `c${n}`, type: 'note', text, color: papers[n] ?? '' }))
  })

const SHAPES: Record<Shape, (l: string[]) => Omit<PlannedWall, 'title'>> = {
  mood: ([feel, look, colours, light, words, note1]) => ({
    pieces: [
      big(feel!, 0, 0, 900),
      zone('look', look!, 0, 150, 640, 520),
      zone('colours', colours!, 670, 150, 380, 240),
      zone('light', light!, 670, 420, 380, 250),
      zone('words', words!, 1080, 150, 320, 520),
      {
        key: 'p',
        type: 'palette',
        colors: ['#1f3a5f', '#b98a44', '#d9c7a8', '#7d8f86'],
        x: 692,
        y: 216,
        w: 336,
        h: 150,
      },
      note('n', note1!, 1102, 216, 276, 'yellow'),
    ],
    lines: [],
  }),
  brief: ([title, ...rest]) => ({ pieces: [big(title!, 0, 0, 1000), ...columns(rest, 150)], lines: [] }),
  story: ([title, what]) => ({
    pieces: [
      big(title!, 0, 0, 1000),
      ...[0, 1, 2, 3, 4, 5].flatMap((n) => {
        const [x, y] = [(n % 3) * 394, 150 + Math.floor(n / 3) * 374]
        return [zone(`z${n}`, String(n + 1), x, y, 370, 350), note(`n${n}`, what!, x + 16, y + 286, 338)]
      }),
    ],
    lines: [],
  }),
  ideas: ([ask, ...ideas]) => ({
    pieces: [
      note('ask', `# ${ask}`, 380, 270, 340, 'yellow'),
      ...ideas.map((idea, i) => {
        const [x, y] = [
          [0, 40],
          [420, 0],
          [840, 40],
          [0, 480],
          [420, 540],
          [840, 480],
        ][i]!
        return note(`i${i}`, idea, x!, y!, 260, ['blue', 'green', 'pink'][i % 3])
      }),
    ],
    lines: ideas.map((_, i) => ({ a: 'ask', b: `i${i}`, text: '' })),
  }),
  plan: ([title, ...rest]) => ({
    pieces: [big(title!, 0, 0, 1000), ...columns(rest, 150, ['', 'yellow', 'green'])],
    lines: [],
  }),
  choice: ([title, ...rest]) => ({ pieces: [big(title!, 0, 0, 1000), ...columns(rest, 150)], lines: [] }),
}

const LOOKS: Record<Shape, Badge> = {
  mood: { sign: 'palette', colour: 'pink' },
  brief: { sign: 'book', colour: 'blue' },
  story: { sign: 'film', colour: 'purple' },
  ideas: { sign: 'bulb', colour: 'yellow' },
  plan: { sign: 'flag', colour: 'green' },
  choice: { sign: 'task', colour: 'teal' },
}

export const templates = () =>
  (Object.keys(SHAPES) as Shape[]).map((shape) => {
    const { name, lines } = t.templates[shape]
    const look = LOOKS[shape]
    return {
      shape,
      look,
      wall: { title: name, icon: look.sign, color: look.colour, ...SHAPES[shape](lines) } satisfies PlannedWall,
    }
  })

/** What a template looks like, as boxes in a square of their own. */
export function sketchOf(wall: PlannedWall) {
  const cards = laidOut(wall.pieces.map((p) => planned(p))).map((m) => m.card)
  const all = bounds(cards.map((c) => rectOf({ ...c })))
  return {
    box: `${all.x - 20} ${all.y - 20} ${all.w + 40} ${all.h + 40}`,
    cards: cards.map((c) => ({
      ...rectOf({ ...c }),
      type: c.type,
      big: c.size === 'big',
      color: c.color,
      colors: c.colors,
    })),
  }
}
