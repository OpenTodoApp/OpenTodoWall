import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { hueOf, isNear, standOut } from './board/colour'
import { curve, headed, heightOfCard, inside, lens, rectOf, smooth, snap, wordsOf, type Rect } from './board/geometry'
import { asMarkdown, layOut, naturalWidth, pastedTable, rowsOf, textOf } from './board/table'
import { linesOf, nextLine, tasksIn, toggleLine } from './board/text'
import { tidy } from './board/tidy'
import { aboutLine } from './data/files'
import { State, type Card, type Change } from './data/model'
import { byWall } from './data/store'
import { partsOf } from './Page'

// The iPhone and the Android app lay words out, merge changes and tidy walls by themselves, and must do it as the app
// here does. This writes what the app here answers into mobile/contract/wall.json; the tests of both phone apps read it.
// After a change on purpose: `UPDATE=1 npx vitest run src/contract.test.ts`, then make the phone apps follow.

/** Letters of made-up widths, the same in all three. */
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
  () =>
    ({
      font: '',
      measureText(this: { font: string }, text: string) {
        const size = Number(/([\d.]+)px/.exec(this.font)![1])
        let width = 0
        for (const c of text) width += (((c.codePointAt(0)! % 7) + 4) * size) / 15
        return { width }
      },
    }) as unknown as RenderingContext,
)

const card = (id: string, more: Partial<Card> = {}): Card => ({
  ...{ id, wall: 'w', type: 'note', x: 0, y: 0, w: 260, h: 0, z: 0, gone: false, text: '', color: '', picture: '' },
  ...{ colors: [], url: '', to: '', path: '', size: '', task: '', done: false, due: '', file: '' },
  ...more,
})
const round = (v: number) => Math.round(v * 1000) / 1000
const box = (r: Rect) => [r.x, r.y, r.w, r.h].map(round)

const texts = [
  '',
  'one two three four five six seven eight nine ten eleven twelve',
  '# A heading that is long enough to take two lines\n\nand words  with   spaces \n- an item\n- \n[ ] a box\n[x] a box that was ticked and goes on for more than one line',
  'incomprehensibilitiesandotherwordsthataretoolongforoneline yes',
  '木の上に大きな鳥がいる。 한국어 문장도 있습니다 カタカナ',
  'emoji 👩‍👩‍👧 and accents è é ü, https://example.com/a/very/long/address?with=many&parts=1',
  '[X] upper\n* star\n#no heading\n-no item\n\u00a0space that does not break\u00a0here',
]
const table =
  'Name\tPrice\tNotes\nBrass lamp\t€ 120\tfrom the market in the square, if it is still there\nChair\t45.50\t'

const words = () =>
  texts.flatMap((text) =>
    [120, 230, 410].flatMap((width) =>
      ['', 'big'].map((size) => ({
        ...{ text, width, size },
        lines: linesOf(text, width, size).map((l) => [l.text, l.style, l.first, l.source, l.y, l.height]),
      })),
    ),
  )

const writing = () => ({
  next: [
    ['[x] a', 5],
    ['- a\n- ', 6],
    ['# a', 3],
    ['- one two', 5],
    ['ab', 1],
  ].map(([text, at]) => ({ text, at, next: nextLine(text as string, at as number) })),
  ticked: [0, 1, 2].map((line) => ({ text: '[ ] a\n[X] b\nc', line, ticked: toggleLine('[ ] a\n[X] b\nc', line) })),
  tasks: ['For Monday\n[ ] one\n[x] two\n[ ]  \n- three', 'none'].map((text) => ({ text, ...tasksIn(text) })),
})

const tables = () => ({
  laid: [280, 480, 900].map((width) => {
    const { columns, rows, height } = layOut(table, width)
    return {
      ...{ text: table, width, height },
      columns: columns.map((c) => [round(c.x), round(c.w), c.number]),
      rows: rows.map((r) => ({ y: r.y, h: r.h, cells: r.cells })),
    }
  }),
  natural: naturalWidth(table),
  markdown: asMarkdown(table),
  kept: ['a\t\tb\n\t\t\n c  d\t\t', '\t\n\t'].map((text) => ({ text, kept: textOf(rowsOf(text)) })),
  pasted: ['a\tb\n"c ""d"""\te', '| a | b |\n|---|:--:|\n| 1 | x \\| y |', 'no table', 'if x:\n\treturn 1'].map(
    (text) => ({
      ...{ text, table: pastedTable(text) },
    }),
  ),
})

const cards = () =>
  [
    card('a', { text: texts[2] }),
    card('b', { type: 'link', url: 'https://www.example.com/a', text: 'Words of a link that take more than one line' }),
    card('c', { type: 'link', url: 'not an address' }),
    card('d', { type: 'task', text: 'Call the printer about the second proof', done: true }),
    card('e', { type: 'file', text: 'Plan', size: '2400000 pdf', file: 'f' }),
    card('f', { type: 'file', text: 'Film', size: '95 mp4', file: 'f', picture: 'p', h: 180 }),
    card('g', { type: 'table', text: table, w: 480 }),
    card('h', { type: 'image', picture: 'p', h: 0 }),
    card('i', { size: 'big', text: '# Big', w: 640 }),
  ].map((c) => ({
    ...{ card: c, height: heightOfCard(c), head: headed(c), words: wordsOf(c) },
    about: c.type === 'file' ? aboutLine(c) : '',
  }))

const rects: Rect[] = [
  { x: 0, y: 0, w: 260, h: 90 },
  { x: 400, y: 20, w: 200, h: 200 },
  { x: -300, y: 400, w: 100, h: 50 },
  { x: 134, y: 215, w: 260, h: 90 },
]
const geometry = () => ({
  curves: rects.flatMap((a) =>
    rects
      .filter((b) => b !== a)
      .map((b) => {
        const c = curve(a, b)
        const at = [c.from, c.c1, c.c2, c.to, c.mid].flatMap((p) => [round(p.x), round(p.y)])
        return { a: box(a), b: box(b), at: [...at, round(c.turn)] }
      }),
  ),
  snaps: [7, 2].map((reach) => {
    const s = snap(rects[3]!, rects.slice(0, 3), reach)
    return { reach, by: [s.dx, s.dy], guides: s.guides.map((g) => ({ ...g })) }
  }),
  lens: rects.slice(1).map((r) => {
    const l = lens({ x: 10, y: 20, w: 380, h: 270 }, r)
    return { content: box(r), to: [l.m, l.x, l.y].map(round) }
  }),
  smooth: smooth([0, 1, 2, 3, 4].map((i) => ({ x: i * 10.04, y: (i * i * 7) % 11 }))),
})

/** A wall with sections, pictures, words and a drawing. */
const wall = (zones: boolean): Card[] => [
  ...(zones
    ? [
        card('z1', { type: 'zone', text: 'One', x: 20, y: 0, w: 520, h: 420 }),
        card('z2', { type: 'zone', text: 'Two', x: 700, y: 10, w: 520, h: 420 }),
      ]
    : []),
  ...Array.from({ length: 24 }, (_, i) => {
    const at = { x: (i * 137) % 1300, y: (i * 89) % 700 }
    if (i % 3 === 0) return card(`c${i}`, { ...at, text: `Note ${i}\n${texts[i % 3]}`, size: i === 21 ? 'big' : '' })
    if (i === 10) return card(`c${i}`, { ...at, type: 'ink', w: 90, h: 40, size: '90 40' })
    if (i === 11) return card(`c${i}`, { ...at, type: 'palette', h: 100, colors: ['#112233', '#c02010'] })
    const color = `#${((i * 1234567) % 0xffffff).toString(16).padStart(6, '0')}`
    return card(`c${i}`, { ...at, type: 'image', w: 180 + i * 4, h: 90 + ((i * 31) % 200), colors: [color] })
  }),
]
const places = (list: Card[]) => list.map((c) => [c.id, c.x, c.y, c.w, c.h])
const order = () => ({
  walls: [wall(false), wall(true)].map((all) => ({
    cards: all,
    inside: all.filter((c) => c.type === 'zone').map((z) => inside(z, all).map((c) => c.id)),
    tidied: {
      reading: places(tidy(all, [], 'reading')),
      colour: places(tidy(all, [], 'colour')),
      some: places(tidy(all, all.slice(-9, -3), 'reading')),
      first: places(tidy(all, all.slice(0, 1), 'reading')),
    },
    page: partsOf(all).map((p) => ({ zone: p.zone?.id ?? null, blocks: p.blocks.map((b) => b.map((c) => c.id)) })),
  })),
})

const COLOURS = ['#8c3422', '#054372', '#8a8f98', '#e0c9a8', '#101010', '#4b8f82']
const colours = () => ({
  hues: COLOURS.map((c) => [c, round(hueOf([c]))]),
  near: COLOURS.flatMap((a) => COLOURS.map((b) => [a, b, isNear([b], a)])),
  pixels: (() => {
    const pixels = Array.from({ length: 200 }, (_, i) =>
      i % 5 === 0 ? [200, 30, 40, 255] : i % 7 === 0 ? [20, (i * 3) % 90, 160, 255] : [240, 238, 230, i % 11 ? 255 : 0],
    )
    return { pixels: pixels.flat(), found: standOut(new Uint8ClampedArray(pixels.flat())) }
  })(),
})

const merging = () => {
  const at = (ms: number, device = 'devA', n = 0) =>
    `${String(1_800_000_000_000 + ms).padStart(13, '0')}-${n.toString(16).padStart(4, '0')}-${device}`
  let n = 0
  const change = (kind: string, entity: string, field: string, value: unknown, stamp: string) =>
    ({ id: `change${n++}`, kind, entity, field, value, at: stamp, step: 'step' }) as Change
  const changes: Change[] = [
    change('wall', 'wall1', 'title', 'First', at(5)),
    change('wall', 'wall1', 'title', 'Too late', at(4)),
    change('wall', 'wall1', 'gone', false, at(1)),
    change('card', 'card1', 'wall', 'wall1', at(1)),
    change('card', 'card1', 'gone', false, at(1)),
    change('card', 'card1', 'x', 12.5, at(1)),
    change('card', 'card1', 'x', 'twelve', at(9)),
    change('card', 'card1', 'w', 0, at(9)),
    change('card', 'card1', 'colors', ['#aabbcc'], at(2)),
    change('card', 'card1', 'colors', ['red'], at(3)),
    change('card', 'card1', 'text', 'B', at(2, 'devB')),
    change('card', 'card1', 'text', 'A', at(2, 'devA')),
    change('card', 'card1', 'z', 3, at(2, 'devA', 1)),
    change('card', 'card1', 'z', 2, at(2, 'devZ', 0)),
    change('card', 'card2', 'wall', 'wall1', at(1)),
    change('card', 'card2', 'type', 'zone', at(1)),
    change('card', 'card2', 'z', 9, at(1)),
    change('card', 'card3', 'wall', 'wall1', at(1)),
    change('card', 'card3', 'gone', true, at(1)),
    change('line', 'line1', 'wall', 'wall1', at(1)),
    change('line', 'line1', 'a', 'card1', at(1)),
    change('line', 'line1', 'b', 'card2', at(1)),
    change('line', 'line2', 'wall', 'wall1', at(1)),
    change('line', 'line2', 'a', 'card1', at(1)),
    change('line', 'line2', 'b', 'card3', at(1)),
    change('comment', 'said1', 'card', 'card1', at(1)),
    change('comment', 'said1', 'text', 'Yes', at(1)),
    change('comment', 'said1', 'when', 1_800_000_000_000, at(1)),
    change('comment', 'said2', 'card', 'card3', at(1)),
    change('comment', 'said2', 'text', 'On a card that is gone', at(1)),
  ]
  const s = new State()
  for (const c of changes) s.apply(c)
  const on = byWall(s)
  return {
    changes,
    walls: [...s.walls.values()],
    cards: on.cards.get('wall1'),
    lines: on.lines.get('wall1')!.map((l) => l.id),
    comments: on.comments.get('wall1')!.map((c) => c.id),
  }
}

it('is what the phone apps are held to', () => {
  const now = `${JSON.stringify(
    {
      ...{ words: words(), writing: writing(), tables: tables(), cards: cards(), geometry: geometry() },
      ...{ order: order(), colours: colours(), merging: merging() },
      rect: box(rectOf(card('a', { x: 3, text: 'a' }))),
    },
    null,
    1,
  )}\n`
  const file = '../mobile/contract/wall.json'
  if (process.env.UPDATE) writeFileSync(file, now)
  expect(now === readFileSync(file, 'utf8'), 'run it with UPDATE=1, and make the phone apps follow').toBe(true)
})
