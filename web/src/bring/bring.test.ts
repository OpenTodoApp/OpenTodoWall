// @vitest-environment node
import 'fake-indexeddb/auto'
import { canvasWall } from './canvas'
import { deflateRawSync } from 'node:zlib'
import { beforeAll, expect, it } from 'vitest'
import { DB } from '../data/db'
import { Store } from '../data/store'
import { zip } from '../export'
import { planOf } from './files'
import { boardIn, milanotePlan, wordsOf } from './milanote'
import { fill, paperOf, put, type Had, type Plan } from './plan'
import { templates } from '../templates'
import { unzip } from './unzip'
import { plain } from './words'

beforeAll(() => {
  // Words are measured by the browser; here every letter is 8 wide.
  globalThis.document ??= {} as Document
  document.createElement = (() => ({
    getContext: () => ({ measureText: (s: string) => ({ width: s.length * 8 }) }),
  })) as never
})

const file = (name: string, text: string) => new File([text], name)
const canvas = (nodes: object[], edges: object[] = []) => JSON.stringify({ nodes, edges })
const box = (id: string, x: number, y: number, more: object) => ({ id, x, y, width: 200, height: 60, ...more })
const found = { picture: 'a'.repeat(64), w: 400, h: 200, colors: ['#112233'] }

let n = 0
async function placed(plan: Plan, pictures = new Map<string, typeof found>(), files: Had['files'] = new Map()) {
  const store = await Store.open(await DB.open(`bring${n++}`))
  const { wall } = put(store, plan, { pictures, files })
  return { store, wall, cards: store.cardsOf(wall) }
}

it('opens a canvas with its groups, colours, lines, pictures and the canvas inside it', async () => {
  const plan = await planOf([
    file(
      'Kitchen.canvas',
      canvas(
        [
          box('g', 0, 0, { type: 'group', label: 'Light', width: 500, height: 400 }),
          box('n', 20, 60, { type: 'text', text: '## Lamp\n- [x] **brass**\n* [[Shop|the shop]]', color: '4' }),
          box('p', 20, 200, { type: 'file', file: 'vault/pics/lamp.png' }),
          box('w', 700, 0, { type: 'file', file: 'Ideas.canvas' }),
          box('l', 700, 300, { type: 'link', url: 'https://www.example.com/x' }),
          box('c', 700, 500, { type: 'text', text: '#aabbcc\n#112233' }),
        ],
        [{ id: 'e', fromNode: 'n', toNode: 'p', label: 'this' }],
      ),
    ),
    file('Ideas.canvas', canvas([box('i', 0, 0, { type: 'text', text: 'More' })])),
    new File(['x'], 'lamp.png', { type: 'image/png' }),
  ])
  const { store, cards } = await placed(plan, new Map([['lamp.png', found]]))
  const by = (type: string) => cards.find((c) => c.type === type)!
  expect(plan.walls.size).toBe(2)
  expect(by('note')).toMatchObject({ text: '# Lamp\n[x] **brass**\n- the shop', color: 'green', x: 20, y: 60 })
  expect(by('image')).toMatchObject({ text: 'lamp', picture: found.picture })
  expect(by('link').text).toBe('example.com')
  expect(by('palette').colors).toEqual(['#aabbcc', '#112233'])
  expect(store.cardsOf(by('wall').to).map((c) => c.text)).toEqual(['More'])
  expect(store.linesOf(by('note').wall)).toMatchObject([{ a: by('note').id, b: by('image').id, text: 'this' }])
  store.undo()
  expect(store.tops()).toEqual([])
})

it('reads a zip others wrote, compressed, and gives back what Wall exported', async () => {
  const text = 'word '.repeat(500)
  const packed = deflateRawSync(text)
  // A stored zip with the bytes and the method of a compressed one
  const whole = new Uint8Array(
    await zip(
      new Map([
        ['Notes/Plan.md', new Uint8Array(packed)],
        ['__MACOSX/x', new Uint8Array(2)],
      ]),
    ).arrayBuffer(),
  )
  const view = new DataView(whole.buffer)
  for (let i = 0; i < whole.length - 4; i++)
    if (view.getUint32(i, true) === 0x02014b50) view.setUint16(i + 10, i && whole[i + 46] === 78 ? 8 : 0, true)
  const files = await unzip(new Blob([whole]))
  expect([...files.keys()]).toEqual(['Notes/Plan.md'])
  expect(await files.get('Notes/Plan.md')!.text()).toBe(text)
  await expect(unzip(new Blob(['no']))).rejects.toThrow()

  const ink =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><path d="M0 0L80 40" fill="none" stroke="#808080"/></svg>'
  const bytes = (s: string) => new TextEncoder().encode(s)
  const ours = zip(
    new Map([
      ['Wall.canvas', bytes(canvas([box('i', 5, 6, { type: 'file', file: 'pictures/i.svg' })]))],
      ['pictures/i.svg', bytes(ink)],
    ]),
  )
  const { cards } = await placed(await planOf([new File([ours], 'Wall.zip')]))
  expect(cards).toMatchObject([{ type: 'ink', path: 'M0 0L80 40', size: '80 40', x: 5, y: 6 }])
})

it('makes a wall of a long page, a column for each headline, and a note of a short one', async () => {
  const page =
    '---\ntags: x\n---\n# Trip\n\n## Before\n- [ ] Passport\n\n![map](img/map%201.png)\nafter it\n## There\nWalk'
  const plan = await planOf([file('trip.md', page), new File(['x'], 'map 1.png')])
  const { store, cards, wall } = await placed(plan, new Map([['map 1.png', found]]))
  expect(store.state.walls.get(wall)!.title).toBe('Trip')
  const zones = cards.filter((c) => c.type === 'zone')
  expect(zones.map((z) => z.text)).toEqual(['Before', 'There'])
  const inFirst = cards.filter((c) => c.type !== 'zone' && c.x < 384).sort((a, b) => a.y - b.y)
  expect(inFirst.map((c) => c.text)).toEqual(['[ ] Passport', 'map', 'after it'])
  expect(inFirst[2]!.y).toBeGreaterThanOrEqual(inFirst[1]!.y + inFirst[1]!.h)
  expect(zones[0]!.h).toBeGreaterThan(inFirst[2]!.y)

  const short = await placed(await planOf([file('a.md', 'Buy *tea*'), file('b.txt', 'and milk')]))
  expect(short.cards.map((c) => c.text)).toEqual(['Buy *tea*', 'and milk'])
})

const at = (parentId: string, x: number, y: number, section = 'CANVAS', index = 0) => ({
  parentId,
  section,
  position: { x, y, index },
})
const doc = (...content: object[]) => ({ type: 'doc', content })
const p = (text: string, marks?: object[]) => ({ type: 'paragraph', content: [{ type: 'text', text, marks }] })
const board = {
  board: 'root',
  elements: {
    root: { elementType: 'BOARD', location: at('home', 0, 0), content: { title: 'Living room' } },
    col: { elementType: 'COLUMN', location: at('root', 10, 5), content: { title: 'Light', width: 34 } },
    c2: { elementType: 'CARD', location: at('col', 0, 0, 'COLUMN', 2), content: { textContent: doc(p('second')) } },
    c1: {
      elementType: 'CARD',
      location: at('col', 0, 0, 'COLUMN', 1),
      content: {
        textContent: doc({ type: 'heading', content: [{ type: 'text', text: 'First' }] }),
        background: { space: 'HSL', h: 45, s: 100, l: 60 },
      },
    },
    under: {
      elementType: 'CARD',
      location: at('root', 10, 16),
      content: { textContent: JSON.stringify(doc(p('under the column'))) },
    },
    img: {
      elementType: 'IMAGE',
      location: at('root', 60, 5),
      content: {
        width: 40,
        image: { original: 'https://img.example.com/a.jpg', width: 800, height: 400 },
        caption: doc(p('A lamp')),
      },
    },
    lost: {
      elementType: 'IMAGE',
      location: at('root', 60, 40),
      content: { image: { original: 'https://img.example.com/gone.jpg' } },
    },
    link: {
      elementType: 'LINK',
      location: at('root', 110, 5),
      content: { link: { url: 'https://shop.example.com/1', title: 'Shop' } },
    },
    list: { elementType: 'TASK_LIST', location: at('root', 110, 30), content: { title: 'To do' } },
    t1: {
      elementType: 'TASK',
      location: at('list', 0, 0, 'LIST', 1),
      content: { textContent: doc(p('measure')), isComplete: true },
    },
    t2: {
      elementType: 'TASK',
      location: at('list', 0, 0, 'LIST', 2),
      content: { textContent: doc(p('buy')), dueDate: '2027-01-31T10:00:00Z' },
    },
    sub: { elementType: 'BOARD', location: at('root', 0, 60), content: { title: 'Rugs' } },
    near: { elementType: 'BOARD', location: at('root', 14, 60), content: { title: 'Empty' } },
    rug: {
      elementType: 'COLOR_SWATCH',
      location: at('sub', 1, 1),
      content: { color: { space: 'RGB', r: 255, g: 0, b: 128 } },
    },
    alias: { elementType: 'ALIAS', location: at('sub', 1, 30), content: { linkTo: 'root' } },
    line: {
      elementType: 'LINE',
      location: at('root', 0, 0),
      content: { start: { elementId: 'img' }, end: { elementId: 'link' }, lineLabel: 'from' },
    },
    free: { elementType: 'LINE', location: at('root', 5, 5), content: { start: { x: 0, y: 0 }, end: { x: 10, y: 4 } } },
    table: {
      elementType: 'TABLE',
      location: at('root', 150, 5),
      content: { tableContent: { data: [[{ value: 'a' }, { value: 2 }]] } },
    },
    talk: { elementType: 'COMMENT_THREAD', location: at('root', 150, 40), content: { threadId: 'th' } },
    pdf: {
      elementType: 'FILE',
      location: at('sub', 60, 1),
      content: { file: { url: 'https://f.example/x.pdf', filename: 'Plan.pdf' } },
    },
    odd: { elementType: 'HOLOGRAM', location: at('root', 0, 0), content: {} },
    inbox: { elementType: 'CARD', location: at('root', 0, 0, 'INBOX'), content: { textContent: 'later' } },
    trash: { elementType: 'CARD', location: at('root', 0, 0, 'TRASH'), content: { textContent: 'no' } },
  },
  comments: {
    th: [
      { timestamp: 2, text: 'and yes' },
      { timestamp: 1, text: 'Really?' },
    ],
  },
}

it('takes a Milanote board over: places, columns, colours, pictures, lines, boards inside', async () => {
  const plan = milanotePlan(board)
  expect(plan.left).toBe(1)
  const { store, cards } = await placed(
    plan,
    new Map([['https://img.example.com/a.jpg', found]]),
    new Map([
      [
        'https://f.example/x.pdf',
        { type: 'file' as const, file: 'f'.repeat(64), size: '9 pdf', text: 'x.pdf', w: 300 },
      ],
    ]),
  )
  const by = (text: string) => cards.find((c) => (c.caption || c.text) === text)!
  const column = by('Light')
  expect(column).toMatchObject({ type: 'zone', x: 100, y: 50, w: 340 })
  const [first, second, under] = [by('# First'), by('second'), by('under the column')]
  expect(first.color).toBe('yellow')
  expect(first.y).toBeGreaterThan(column.y)
  expect(second.y).toBeGreaterThan(first.y)
  // The column is taller here than it was there, so what stood under it moved down.
  expect(under.y).toBeGreaterThanOrEqual(column.y + column.h)
  expect(by('A lamp')).toMatchObject({ type: 'image', x: 600, y: 50, w: 400, h: 200 })
  expect(by('img.example.com')).toMatchObject({ type: 'link', url: 'https://img.example.com/gone.jpg' })
  expect(by('Shop')).toMatchObject({ type: 'link', url: 'https://shop.example.com/1' })
  expect(by('# To do\n[x] measure\n[ ] buy (2027-01-31)').type).toBe('note')
  expect(by('a\t2').type).toBe('table')
  expect(by('Really?\n\nand yes').color).toBe('yellow')
  expect(by('later').x).toBeGreaterThan(by('Unsorted').x)
  expect(by('no')).toBeUndefined()
  expect(cards.find((c) => c.type === 'ink')).toMatchObject({ x: 46, y: 46, size: '108 48', path: 'M4 4L104 44' })
  expect(store.linesOf(column.wall)).toMatchObject([{ a: by('A lamp').id, b: by('Shop').id, text: 'from' }])
  const [sub, near] = cards.filter((c) => c.type === 'wall')
  expect(sub!.x + sub!.w).toBeLessThan(near!.x)
  const inSub = store.cardsOf(sub!.to)
  expect(inSub).toHaveLength(3)
  expect(inSub.find((c) => c.type === 'palette')!.colors).toEqual(['#ff0080'])
  expect(inSub.find((c) => c.type === 'file')).toMatchObject({
    text: 'Plan.pdf',
    size: '9 pdf',
    x: 600,
    file: 'f'.repeat(64),
  })
  expect(inSub.find((c) => c.type === 'note')!.text).toBe('→ Living room')
  expect(store.tops().map((w) => w.title)).toEqual(['Living room'])
})

it('reads the board the extension hands over, and nothing else', async () => {
  // @ts-expect-error The extension is plain JavaScript
  const { addressWith, boardAt } = await import('../../../extension/milanote.js')
  const url = new URL(await addressWith('https://wall.example.com', board))
  expect(url.pathname + url.search).toBe('/add')
  expect((await boardIn(url.hash))!.walls.get('root')!.title).toBe('Living room')
  expect(await boardIn('#something')).toBeNull()
  await expect(boardIn('#milanote=AAAA')).rejects.toThrow()
  expect(boardAt('https://app.milanote.com/1Abc23defG/living-room?p=xyz')).toEqual({ id: '1Abc23defG', link: 'xyz' })
  for (const no of [
    'https://milanote.com/1Abc23defG',
    'https://app.milanote.com/',
    'https://evil.example/app.milanote.com',
    undefined,
  ])
    expect(boardAt(no)).toBeNull()
})

it('reads the text of both editors Milanote had', () => {
  const list = { type: 'bulletList', content: [{ type: 'listItem', content: [p('one'), p('more')] }] }
  const check = { type: 'checkListItem', attrs: { checked: true }, content: [p('done')] }
  const link = p('here', [{ type: 'link', attrs: { href: 'https://a.example/' } }])
  expect(wordsOf(doc(list, check, link))).toBe('- one\nmore\n[x] done\n[here](https://a.example/)')
  const blocks = [
    { text: 'Title', type: 'header-one' },
    { text: 'see it', type: 'unstyled', entityRanges: [{ offset: 4, length: 2, key: 0 }] },
    { text: 'x', type: 'unordered-list-item' },
  ]
  expect(wordsOf({ blocks, entityMap: { 0: { data: { url: 'https://b.example/' } } } })).toBe(
    '# Title\nsee [it](https://b.example/)\n- x',
  )
  expect(() => milanotePlan(null)).toThrow()
})

it('finds the nearest paper', () => {
  expect(['#ffd14d', '#7cd651', '#4ebafd', '#ff5757', '#5f6672', '#ffffff'].map(paperOf)).toEqual([
    'yellow',
    'green',
    'blue',
    'pink',
    '',
    '',
  ])
  expect(plain('**a** and `b` 2*3*4 [x](https://e.example)')).toBe('**a** and b 2*3*4 [x](https://e.example)')
})

it('keeps how a line looks, and turns the one with its arrow at the beginning', () => {
  const ends = [{}, { fromEnd: 'arrow' }, { toEnd: 'none' }, { fromEnd: 'arrow', toEnd: 'none' }]
  const wall = canvasWall(
    canvas(
      [],
      ends.map((e) => ({ fromNode: 'n', toNode: 'p', color: '1', style: 'dashed', ...e })),
    ),
    'w',
    () => null,
  )
  expect(wall.lines.map((l) => [l.a, l.ends])).toEqual([
    ['n', ''],
    ['n', 'both'],
    ['n', 'none'],
    ['p', ''],
  ])
  expect(wall.lines[0]).toMatchObject({ color: 'red', style: 'dashed' })
})

it('begins from a template, and copies a wall with the walls in it', async () => {
  const store = await Store.open(await DB.open('templates'))
  let wall = ''
  for (const { wall: planned } of templates()) {
    store.edit((d) => (wall = d.add('wall', { title: 'New wall' })))
    fill(store, wall, planned, true)
    expect(store.state.walls.get(wall)!.title).toBe(planned.title)
    expect(store.cardsOf(wall)).toHaveLength(planned.pieces.length)
    expect(store.linesOf(wall)).toHaveLength(planned.lines.length)
    expect(store.cardsOf(wall).some((c) => JSON.stringify(c).includes('undefined'))).toBe(false)
  }
  let [inner, copy] = ['', '']
  store.edit((d) => {
    inner = d.add('wall', { title: 'Inner' })
    const a = d.add('card', { wall: inner, text: 'deep' })
    d.add('line', { wall: inner, a, b: d.add('card', { wall: inner, text: 'deeper', z: 1 }), text: 'to' })
    d.add('card', { wall, type: 'wall', to: inner })
  })
  store.edit((d) => (copy = store.copyWall(d, wall, 'Again')))
  const door = store.cardsOf(copy).find((c) => c.type === 'wall')!
  expect(door.to).not.toBe(inner)
  expect(store.cardsOf(door.to).map((c) => c.text)).toEqual(['deep', 'deeper'])
  expect(store.linesOf(door.to)).toHaveLength(1)
  store.undo()
  expect(store.tops().some((w) => w.title === 'Again')).toBe(false)
  expect(store.cardsOf(inner)).toHaveLength(2)
})
