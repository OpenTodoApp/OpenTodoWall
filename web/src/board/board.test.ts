import { describe, expect, it } from 'vitest'
import type { Card } from '../data/model'
import { hueOf, isNear, standOut } from './colour'
import { lens, meets, rectOf, snap } from './geometry'
import { nearOf } from './near'
import { breakLines, LOOKS, nextLine, toggleLine } from './text'
import { passes, thinned } from './ink'
import { aligned } from './arrange'
import { cropOf, cropped, partStyle } from './crop'
import { settled } from './columns'
import { roomFor } from './room'
import { tidy } from './tidy'

const card = (id: string, more: Partial<Card> = {}): Card => ({
  id,
  wall: 'w',
  type: 'image',
  x: 0,
  y: 0,
  w: 200,
  h: 100,
  z: 0,
  locked: false,
  aside: false,
  gone: false,
  text: '',
  color: '',
  picture: '',
  colors: [],
  crop: '',
  caption: '',
  url: '',
  to: '',
  path: '',
  stroke: '',
  original: '',
  size: '',
  task: '',
  done: false,
  due: '',
  file: '',
  ...more,
})

describe('room', () => {
  it('is made under what grows, all the way down, and nowhere else', () => {
    const all = [
      card('z', { type: 'zone', x: -20, y: -20, w: 240, h: 360 }),
      card('a', { h: 100 }),
      card('b', { y: 110, h: 100 }),
      card('c', { y: 220, h: 100 }),
      card('beside', { x: 400, y: 110 }),
      card('far', { y: 900 }),
    ]
    const made = roomFor(all, [{ ...all[1]!, h: 200 }])
    expect(Object.fromEntries(made)).toEqual({ b: { y: 220 }, c: { y: 340 }, z: { h: 480 } })
  })
})

describe('words', () => {
  const lines = (text: string, width = 100) => breakLines(text, width, LOOKS, (s) => s.length * 10)
  const said = (text: string, width?: number) => lines(text, width).map((l) => l.text)
  it('break where a line is full', () => {
    expect(said('one two three four')).toEqual(['one two', 'three four'])
    expect(said('incomprehensible')).toEqual(['incomprehe', 'nsible'])
    expect(said('木の上に大きな鳥がいる')).toEqual(['木の上に大きな鳥がい', 'る'])
  })
  it('keep empty lines, and say which line was written', () => {
    expect(lines('a\n\n[x] b').map((l) => [l.text, l.style, l.source])).toEqual([
      ['a', 'text', 0],
      ['', 'text', 1],
      ['b', 'done', 2],
    ])
  })
  it('go on with a list, and end it on an empty item', () => {
    expect(nextLine('[x] a', 5)).toEqual({ text: '[x] a\n[ ] ', at: 10 })
    expect(nextLine('- a\n- ', 6)).toEqual({ text: '- a\n', at: 4 })
    expect(nextLine('ab', 1)).toEqual({ text: 'a\nb', at: 2 })
  })
  it('tick one box', () => {
    expect(toggleLine('[ ] a\n[ ] b', 1)).toBe('[ ] a\n[x] b')
    expect(toggleLine('[x] a\n[ ] b', 0)).toBe('[ ] a\n[ ] b')
  })
})

describe('tidying', () => {
  const heap = Array.from({ length: 30 }, (_, i) =>
    card(`${i}`, { x: (i * 37) % 300, y: (i * 53) % 200, h: 60 + ((i * 31) % 200) }),
  )
  const apart = (cards: Card[]) => cards.every((a, i) => cards.slice(i + 1).every((b) => !meets(rectOf(a), rectOf(b))))
  it('leaves no card on another, and every picture in its shape', () => {
    const done = tidy(heap, [], 'reading')
    expect(done).toHaveLength(30)
    expect(apart(done)).toBe(true)
    for (const c of done) {
      const was = heap.find((o) => o.id === c.id)!
      expect(c.h / c.w).toBeCloseTo(was.h / was.w, 1)
    }
  })
  it('keeps what is in a section in it, and the sections apart', () => {
    const zones = [
      card('z1', { type: 'zone', w: 520, h: 420 }),
      card('z2', { type: 'zone', x: 300, y: 10, w: 520, h: 420 }),
    ]
    const done = tidy([...zones, ...heap.map((c) => ({ ...c, x: c.x - 90 }))], [], 'reading')
    const after = done.filter((c) => c.type === 'zone')
    expect(apart(after)).toBe(true)
    expect(apart(done.filter((c) => c.type !== 'zone'))).toBe(true)
  })
  it('puts colours in the order of the rainbow, and the greys last', () => {
    const colors = ['#808080', '#0000ff', '#ff0000', '#00aa00']
    const done = tidy(
      colors.map((c, i) => card(c, { x: i * 300, colors: [c] })),
      [],
      'colour',
    )
    expect(done.map((c) => c.id)).toEqual(['#ff0000', '#00aa00', '#0000ff', '#808080'])
    expect(hueOf([])).toBeGreaterThan(hueOf(['#808080']))
  })
})

describe('a column', () => {
  const zone = card('z', { type: 'zone', size: 'column', w: 314, h: 400 })
  const three = ['a', 'b', 'c'].map((id, i) => card(id, { x: 22, y: 66 + i * 112, w: 270 }))
  const all = [zone, ...three]
  const step = (...cards: Card[]) => settled(all, new Map(cards.map((c) => [c.id, c])))
  const ys = (made: Map<string, Card>) => ['a', 'b', 'c'].map((id) => made.get(id)?.y)
  it('closes the gap of a card that leaves, and one that is deleted', () => {
    expect(ys(step({ ...three[0]!, x: 900 }))).toEqual([undefined, 66, 178])
    expect(ys(step({ ...three[1]!, gone: true }))).toEqual([66, undefined, 178])
  })
  it('makes room where a card is put, and keeps the order when one grows', () => {
    expect(ys(step({ ...three[2]!, y: 100 }))).toEqual([66, 290, 178])
    expect(ys(step({ ...three[0]!, h: 500 }))).toEqual([66, 578, 690])
  })
  it('keeps the shape of a picture, and is as tall as what is in it', () => {
    const made = step(card('d', { x: 30, y: 395, w: 540, h: 200, type: 'image' }))
    expect(made.size).toBe(0)
    const inside = step(card('d', { x: 30, y: 250, w: 108, h: 40, type: 'image' }))
    expect(inside.get('d')).toMatchObject({ x: 22, w: 270, h: 100 })
    expect(inside.get('z')!.h).toBe(66 + 4 * 112 - 12 + 22)
  })
  it('leaves others alone', () => {
    expect(step(card('d', { x: 900 })).size).toBe(0)
  })
  it('leaves a drawing where it was drawn', () => {
    const ink = card('i', { type: 'ink', x: 30, y: 250, w: 100, h: 20 })
    expect(step(ink).size).toBe(0)
    const made = settled([...all, ink], new Map([['b', { ...three[1]!, h: 400 }]]))
    expect(made.has('i')).toBe(false)
    expect(made.get('c')!.y).toBe(590)
  })
  it('takes its cards with it', () => {
    const made = step({ ...zone, x: 1000 }, ...three.map((c) => ({ ...c, x: c.x + 1000 })))
    expect(made.get('b')).toMatchObject({ x: 1022, y: 178 })
  })
})

it('finds colours that look alike', () => {
  expect(isNear(['#0a4678'], '#054372')).toBe(true)
  expect(isNear(['#96351e'], '#054372')).toBe(false)
  expect(isNear(['#888888'], '#8a8f98')).toBe(true)
  const half = new Uint8ClampedArray(800).map((_, i) =>
    i % 4 === 3 ? 255 : i < 400 ? [200, 0, 0][i % 4]! : [0, 0, 200][i % 4]!,
  )
  expect(standOut(half).sort()).toEqual(['#0000c8', '#c80000'])
})

describe('arranging', () => {
  const at = (id: string, x: number, y: number, w = 100) => card(id, { x, y, w, h: 50 })
  const xs = (m: Map<string, { x: number; y: number }>) => [...m].map(([id, { x }]) => `${id}${x}`).sort()
  const three = [at('a', 0, 0), at('b', 110, 10), at('c', 400, 30, 200)]
  it('lines cards up', () => {
    expect(xs(aligned(three, three, 'left'))).toEqual(['a0', 'b0', 'c0'])
    expect(xs(aligned(three, three, 'right'))).toEqual(['a500', 'b500', 'c400'])
    expect([...aligned(three, three, 'middle').values()].map((p) => p.y)).toEqual([15, 15, 15])
  })
  it('gives them the same room, and some when there is none', () => {
    expect(xs(aligned(three, three, 'across'))).toEqual(['a0', 'b200', 'c400'])
    const heap = [at('a', 0, 0), at('b', 10, 0), at('c', 20, 0)]
    expect(xs(aligned(heap, heap, 'across'))).toEqual(['a0', 'b120', 'c240'])
  })
  it('takes along what is in a section', () => {
    const zone = card('z', { type: 'zone', x: 300, y: 0, w: 200, h: 200 })
    const all = [zone, at('in', 320, 20), at('a', 0, 0)]
    expect(xs(aligned(all, [zone, all[1]!, all[2]!], 'left'))).toEqual(['a0', 'in20', 'z0'])
  })
})

describe('a drawing', () => {
  const ring = card('i', {
    type: 'ink',
    x: 100,
    y: 100,
    w: 200,
    h: 200,
    size: '100 100',
    path: 'M0 0L100 0L100 100L0 100L0 0',
  })
  it('is pressed on its line, not in what it goes around', () => {
    expect(passes(ring, { x: 200, y: 102 }, 5)).toBe(true)
    expect(passes(ring, { x: 300, y: 250 }, 5)).toBe(true)
    expect(passes(ring, { x: 200, y: 200 }, 5)).toBe(false)
  })
  it('keeps the points that say something', () => {
    const line = Array.from({ length: 101 }, (_, i) => ({ x: i / 10, y: 0 }))
    expect(thinned(line, 2).map((p) => p.x)).toEqual([0, 2, 4, 6, 8, 10])
  })
})

describe('a picture', () => {
  const all = { x: 100, y: 50, w: 400, h: 200 }
  it('is cropped to a part, and is whole again', () => {
    const c = cropped(all, { x: 100, y: 50, w: 200, h: 100 })
    expect(c).toEqual({ x: 200, y: 100, w: 200, h: 100, crop: '0.25 0.25 0.5 0.5' })
    expect(cropOf(c)).toEqual({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 })
    expect(partStyle(c)).toMatchObject({ width: '200%', height: '200%', left: '-50%', top: '-50%' })
    expect(cropped(all, { x: 0.3, y: 0, w: 399.5, h: 200 })).toEqual({ ...all, crop: '' })
  })
  it('is shown whole when what says the part is nonsense', () => {
    for (const crop of ['', 'a', '0 0 2 1', '0 0 0 0', '-1 0 1 1', '0.5 0 0.9 1', '0 0 1'])
      expect(cropOf({ crop })).toEqual({ x: 0, y: 0, w: 1, h: 1 })
  })
})

it('lines a card up with its neighbours, within reach', () => {
  const at = { x: 0, y: 0, w: 100, h: 50 }
  expect(snap({ x: 4, y: 200, w: 100, h: 50 }, [at], 6)).toMatchObject({ dx: -4, dy: 0 })
  expect(snap({ x: 20, y: 200, w: 100, h: 50 }, [at], 6).guides).toEqual([])
})

it('shows a nested wall whole in its card', () => {
  const box = { x: 100, y: 100, w: 380, h: 270 }
  const content = { x: -500, y: 40, w: 2000, h: 900 }
  const { m, x, y } = lens(box, content)
  expect(x + content.x * m).toBeGreaterThanOrEqual(box.x)
  expect(x + (content.x + content.w) * m).toBeLessThanOrEqual(box.x + box.w)
  expect(y + content.y * m).toBeGreaterThanOrEqual(box.y)
  expect(y + (content.y + content.h) * m).toBeLessThanOrEqual(box.y + box.h)
})

describe('the cards near a place', () => {
  it('are those that looking at each one finds, in the same order', () => {
    let seed = 7
    const any = (to: number) => (seed = (seed * 16807) % 2147483647) % to
    const cards = Array.from({ length: 400 }, (_, i) =>
      card(`c${i}`, {
        type: i % 20 ? 'image' : 'zone',
        x: any(20000) - 10000,
        y: any(20000) - 10000,
        w: i % 20 ? 200 : 9000,
        h: i % 20 ? 100 : 9000,
      }),
    )
    const near = nearOf(cards)
    for (const size of [0, 300, 5000, 100000]) {
      const box = { x: any(20000) - 10000, y: any(20000) - 10000, w: size, h: size }
      expect(near.in(box)).toEqual(cards.filter((c) => meets(rectOf(c), box)))
    }
    expect(nearOf(cards)).toBe(near)
    expect(near.byId.get('c5')).toBe(cards[5])
  })
})
