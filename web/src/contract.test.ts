import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { hueOf, isNear, standOut } from './board/colour'
import { curve, headed, heightOfCard, inside, lens, rectOf, smooth, snap, wordsOf, type Rect } from './board/geometry'
import { ALIGNS, aligned } from './board/arrange'
import { COLUMN, settled } from './board/columns'
import { cropOf, cropped } from './board/crop'
import { passes, thinned } from './board/ink'
import { bare, begin, BOLD, ITALIC, link, literal, mark, runsOf, STRIKE, type Run } from './board/inline'
import { asMarkdown, layOut, naturalWidth, pastedTable, rowsOf, textOf } from './board/table'
import { roomFor } from './board/room'
import { linesOf, nextLine, tasksIn, toggleLine } from './board/text'
import { tidy } from './board/tidy'
import { aboutLine } from './data/files'
import { Clock } from './data/clock'
import type { DB } from './data/db'
import { merge } from './data/merge'
import { newCard, State, type Card, type Change } from './data/model'
import { byWall, Store } from './data/store'
import { find } from './find'
import { isUnnamed, nameOf } from './links'
import { partsOf } from './parts'
import { badgeOf, BADGES, SIGNS } from './ui/badge'
import { ICONS } from './ui/icons'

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

const card = (id: string, more: Partial<Card> = {}): Card => ({ ...newCard(id), wall: 'w', ...more })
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
  '- **bold words that go** on *in italics and* ~~struck~~ with [a name of two words](https://example.com/a_(b)) and https://example.com/x_y.',
  '# A **bold** headline\n[x] __done__ and _leaning_',
]
const said = (runs: Run[]) =>
  runs.map((r) => [r.text, `${r.bold ? 'b' : ''}${r.italic ? 'i' : ''}${r.strike ? 's' : ''}`, r.url ?? ''])
const table =
  'Name\tPrice\tNotes\nBrass lamp\t€ 120\tfrom the market in the square, if it is still there\nChair\t45.50\t'

const words = () =>
  texts.flatMap((text) =>
    [120, 230, 410].flatMap((width) =>
      ['', 'big', 'caption'].map((size) => ({
        ...{ text, width, size },
        lines: linesOf(text, width, size).map((l) => [l.text, l.style, l.first, l.source, l.y, l.height, said(l.runs)]),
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

const lines = [
  '***both*** and **bold *leaning* inside** it',
  'snake_case_name and 2 * 3 * 4, ** not ** this',
  'a**b**c but a*b*c and a_b_c',
  '\\*kept\\* \\[so\\] a\\b **open',
  '[a **bold** name](mailto:someone@example.com) [no](ftp://x) [](https://example.com)',
  'https://a.example/?q=1&b=(2). xhttps://no.example "https://b.example/~x~"',
  '~~a~~b~~ *a **b* c** __d _e_ f__',
  'l’*été* _é_è',
  '',
]
const marks = () => ({
  runs: lines.map((line) => ({ line, runs: said(runsOf(line)), bare: bare(line), literal: literal(line) })),
  marked: [
    ['one two', 5, 5, BOLD],
    ['one **two**', 6, 9, BOLD],
    ['one **two**', 9, 9, BOLD],
    ['one **two**', 4, 11, BOLD],
    ['one **two**', 6, 9, ITALIC],
    ['one ***two***', 7, 10, ITALIC],
    ['- one\n[ ] two\n', 0, 14, STRIKE],
    ['- ~~one~~\n[ ] ~~two~~', 0, 21, STRIKE],
    ['# one', 0, 5, BOLD],
    ['one  two ', 3, 9, BOLD],
    ['', 0, 0, BOLD],
  ].map(([text, from, to, m]) => ({
    ...{ text, from, to, mark: m },
    next: mark({ text: text as string, from: from as number, to: to as number }, m as string),
  })),
  links: [
    ['see here', 4, 8, ''],
    ['see here', 4, 8, 'https://example.com'],
    ['https://example.com', 0, 19, ''],
    ['see ', 4, 4, ''],
  ].map(([text, from, to, url]) => ({
    ...{ text, from, to, url },
    next: link({ text: text as string, from: from as number, to: to as number }, url as string),
  })),
  begun: [
    ['one\ntwo', 5, 5, '- '],
    ['one\n- two', 7, 7, '- '],
    ['- one\n# two\nthree', 2, 10, '[ ] '],
    ['[x] one\n[ ] two', 0, 15, '[ ] '],
    ['one', 0, 0, '# '],
  ].map(([text, from, to, as]) => ({
    ...{ text, from, to, as },
    next: begin({ text: text as string, from: from as number, to: to as number }, as as string),
  })),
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
    card('j', { type: 'image', picture: 'p', h: 180, caption: 'The **first** proof, as it came from the printer' }),
    card('k', { type: 'file', text: 'Film', size: '95 mp4', file: 'f', picture: 'p', h: 180, caption: 'Said' }),
    card('l', { type: 'file', text: 'Plan', size: '95 pdf', file: 'f', caption: 'Without a picture' }),
    card('m', { type: 'link', url: 'https://example.com/a', text: 'A page with its picture', picture: 'p', w: 313 }),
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
/** The same, where the first section is a column. */
const columned = (): Card[] => {
  const all = wall(true).map((c) => (c.id === 'z1' ? { ...c, size: COLUMN, w: 314 } : c))
  const next = settled(wall(true), new Map([['z1', all[0]!]]))
  return all.map((c) => next.get(c.id) ?? c)
}
const places = (list: Card[]) => list.map((c) => [c.id, c.x, c.y, c.w, c.h])
const order = () => ({
  walls: [wall(false), wall(true), columned()].map((all) => ({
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

const columns = () => {
  const all = columned()
  const [zone, ...rest] = all
  const mine = inside(zone!, rest)
  const other = rest.find((c) => !mine.includes(c) && c.type === 'image')!
  const steps: Card[][] = [
    [{ ...mine[2]!, y: mine[0]!.y - 20 }],
    [{ ...mine[0]!, x: 2000 }],
    [{ ...mine[0]!, text: `${texts[1]} ${texts[1]}` }],
    [{ ...mine[1]!, gone: true }],
    [{ ...other, x: zone!.x + 10, y: mine[1]!.y }],
    [{ ...zone!, w: 420 }],
    [{ ...zone!, x: 900 }, ...mine.map((c) => ({ ...c, x: c.x + 880 }))],
    [{ ...zone!, size: '' }],
    [card('new', { type: 'palette', h: 100, x: zone!.x + 22, y: mine[1]!.y - 60 })],
  ]
  return {
    cards: all,
    steps: steps.map((after) => ({
      after,
      settled: places([...settled(all, new Map(after.map((c) => [c.id, c]))).values()]),
    })),
  }
}

const room = () =>
  [columned(), wall(true)].map((some) => {
    const all = [...some, card('far', { x: 2000, y: 0, h: 50, type: 'image' })]
    return {
      cards: all,
      grown: ['c0', 'c3', 'c7', 'c9', 'c13', 'far'].map((id, i) => {
        const one = { ...all.find((c) => c.id === id)!, type: 'image', text: '', size: '', h: 400 + i * 90 } as Card
        return { one, made: [...roomFor(all, [one])].map(([at, p]) => [at, p.y ?? null, p.h ?? null]) }
      }),
    }
  })

const links = () =>
  [
    ['https://www.example.com/', ''],
    ['https://www.example.com/a/b-long_name.html?x=1', 'b long name'],
    ['https://example.com/caff%C3%A8', 'example.com'],
    ['https://example.com/100%', 'Mine'],
    ['https://example.com/a', 'https://example.com/a'],
  ].map(([url, text]) => ({ url, text, name: nameOf(url!), unnamed: isUnnamed(card('a', { url, text })) }))

const arranging = () => {
  const all = wall(true)
  return {
    cards: all,
    chosen: ['z1', 'c0', 'c13', 'c17', 'c22'],
    to: Object.fromEntries(
      ALIGNS.map((how) => {
        const chosen = all.filter((c) => ['z1', 'c0', 'c13', 'c17', 'c22'].includes(c.id))
        return [how, [...aligned(all, chosen, how)].map(([id, p]) => [id, p.x, p.y])]
      }),
    ),
  }
}

const drawing = () => {
  const drawn = card('i', { type: 'ink', x: 100, y: 50, w: 200, h: 80, size: '100 40', path: 'M0 0Q50 0 50 20L100 40' })
  const points = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: i * i, y: i }))
  return {
    thinned: thinned(points, 6).map((p) => [p.x, p.y]),
    card: drawn,
    passes: [
      [100, 50, 4],
      [200, 60, 4],
      [200, 44, 4],
      [300, 130, 1],
      [150, 110, 9],
      [307, 130, 4],
    ].map(([x, y, reach]) => ({ at: [x, y, reach], yes: passes(drawn, { x: x!, y: y! }, reach!) })),
  }
}

const crops = () => ({
  of: ['', '0.1 0.2 0.5 0.6', '0 0 1 1.0005', '0.5 0 0.6 1', '0 0 0.01 1', 'a b c d', '0.1 0.2 0.5'].map((crop) => ({
    crop,
    part: box(cropOf({ crop })),
  })),
  to: [
    { x: 10, y: 20, w: 100, h: 50 },
    { x: 0, y: 0, w: 300, h: 199.5 },
  ].map((part) => ({ part: box(part), card: cropped({ x: 5, y: 6, w: 300, h: 200 }, part) })),
})

const together = () =>
  [
    ['a\nb\nc', 'a\nB\nc', 'a\nb\nc\nd'],
    ['a\nb\nc', 'a\nmine\nc', 'a\ntheirs\nc'],
    ['a', 'a', 'b'],
    ['a', 'b', 'a'],
    ['', 'mine', 'theirs'],
    ['a\nb\nc\nd', 'd\na\nb', 'a\nc\nd\ne'],
    ['a\nb', 'b', 'a\nb\nc'],
  ].map(([before, mine, theirs]) => ({ before, mine, theirs, both: merge(before!, mine!, theirs!) }))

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

const recent = () => {
  const at = (s: number) => `${String(1_800_000_000_000 + s * 1000).padStart(13, '0')}-0000-dev`
  const made = (kind: string, entity: string, fields: Record<string, unknown>, s: number) =>
    Object.entries(fields).map(
      ([field, value]) => ({ id: entity + field, kind, entity, field, value, at: at(s), step: 's' }) as Change,
    )
  const changes = [
    ...made('wall', 'w1', { title: 'One', gone: false }, 1),
    ...made('wall', 'w2', { title: 'Two', gone: false }, 2),
    ...made('wall', 'w3', { title: 'Three', gone: false }, 3),
    ...made('wall', 'w4', { title: 'Inside one', gone: false }, 4),
    ...made('card', 'door', { wall: 'w1', type: 'wall', to: 'w4', gone: false }, 4),
    ...made('card', 'c1', { wall: 'w4', text: 'A **Caffè**\nhere', gone: false }, 9),
    ...made('card', 'c2', { wall: 'w3', type: 'image', picture: 'p', caption: 'un *caffè*', gone: true }, 5),
    ...made('card', 'c3', { wall: 'w2', type: 'image', picture: 'p', caption: 'un *caffè*', gone: false }, 5),
    ...made('wall', 'w3', { pinned: true }, 99),
    ...made('wall', 't1', { title: 'A template', template: true, gone: false }, 20),
    ...made('wall', 't2', { title: 'Inside it', gone: false }, 20),
    ...made('card', 'door2', { wall: 't1', type: 'wall', to: 't2', gone: false }, 20),
    ...made('card', 'c4', { wall: 't2', text: 'caffè of a template', gone: false }, 20),
    ...made('card', 'c5', { wall: 'w2', text: 'caffè aside', aside: true, gone: false }, 6),
    ...made('card', 'c6', { wall: 'w2', text: 'later', aside: true, gone: false }, 7),
    ...made('line', 'l1', { wall: 'w2', a: 'c3', b: 'c5', gone: false }, 7),
    ...made('comment', 's1', { wall: 'w2', card: 'c5', text: 'Hm', gone: false }, 7),
  ]
  const store = new Store({ name: '' } as DB, new Clock('dev'))
  store.take(changes)
  const told = (inner: boolean) => store.recent(inner).map((r) => [r.wall.id, r.at])
  return {
    ...{ changes, tops: store.tops().map((w) => w.id), outer: told(false), inner: told(true) },
    found: find(store, 'CAFFE').map((f) => [f.card.id, f.text]),
    templates: store.templates().map((w) => w.id),
    on: [store.cardsOf('w2'), store.asideOf('w2'), store.linesOf('w2'), store.commentsOf('w2')].map((l) =>
      l.map((o) => o.id),
    ),
  }
}

const badges = () => ({
  colours: Object.entries(BADGES).map(([name, [top, bottom]]) => [name, top, bottom]),
  signs: SIGNS.map((s) => [s, ICONS[s]]),
  walls: [
    ...Array.from({ length: 24 }, (_, i) => ({ id: `0${i}hq-${'wallà'.repeat(i)}`, icon: '', color: '' })),
    { id: 'a', icon: 'music', color: 'red' },
    { id: 'a', icon: 'dragon', color: 'constructor' },
  ].map((w) => ({ ...w, badge: badgeOf(w) })),
})

it('is what the phone apps are held to', () => {
  const now = `${JSON.stringify(
    {
      ...{ words: words(), writing: writing(), tables: tables(), cards: cards(), geometry: geometry() },
      ...{ order: order(), colours: colours(), merging: merging() },
      ...{ marks: marks(), columns: columns(), arranging: arranging(), drawing: drawing(), crops: crops() },
      ...{ together: together(), recent: recent(), badges: badges(), room: room(), links: links() },
      rect: box(rectOf(card('a', { x: 3, text: 'a' }))),
    },
    null,
    1,
  )}\n`
  const file = '../mobile/contract/wall.json'
  if (process.env.UPDATE) writeFileSync(file, now)
  expect(now === readFileSync(file, 'utf8'), 'run it with UPDATE=1, and make the phone apps follow').toBe(true)
})
