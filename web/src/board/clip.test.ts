import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { newCard, type Card } from '../data/model'
import { DB } from '../data/db'
import { Store } from '../data/store'
import { clipIn, copy, move, wordsOut } from './clip'

// jsdom paints nothing: words are as wide as they are long.
HTMLCanvasElement.prototype.getContext = (() => ({ measureText: (s: string) => ({ width: s.length * 7 }) })) as never

const card = (more: Partial<Card>): Card => ({ ...newCard(''), ...more }) as Card

it('takes only what this Wall copied', () => {
  const clip = { site: location.origin, ids: ['a'], cut: false }
  expect(clipIn(JSON.stringify(clip))).toEqual(clip)
  expect(clipIn(JSON.stringify({ ...clip, site: 'https://other.example' }))).toBeUndefined()
  expect(clipIn(JSON.stringify({ ...clip, ids: [] }))).toBeUndefined()
  expect(clipIn('')).toBeUndefined()
})

it('says cards in words, in the order they are read', () => {
  const words = wordsOut(
    [
      card({ text: 'second', y: 300 }),
      card({ type: 'task', text: 'Call', done: true, y: 600 }),
      card({ type: 'wall', to: 'w', y: 900 }),
      card({ type: 'link', text: 'A page', url: 'https://a.example/' }),
    ],
    () => 'Kitchen',
  )
  expect(words).toBe('[A page](https://a.example/)\n\nsecond\n\n[x] Call\n\nKitchen')
})

it('never puts a wall in itself, or in one it holds', async () => {
  const store = await Store.open(await DB.open('clip'))
  let [outer, inner, door, note] = ['', '', '', '']
  store.edit((d) => {
    outer = d.add('wall', {})
    inner = d.add('wall', {})
    door = d.add('card', { wall: outer, type: 'wall', to: inner })
    note = d.add('card', { wall: outer, text: 'x', x: 500 })
  })
  const both = [door, note].map((id) => store.state.cards.get(id)!)
  store.edit((d) => expect(move(store, d, both, inner, { x: 0, y: 0 })).toEqual([note]))
  expect(store.cardsOf(outer).map((c) => c.id)).toEqual([door])
  expect(store.state.cards.get(note)).toMatchObject({ wall: inner, x: 0 })
  store.undo()
  store.edit((d) => expect(copy(store, d, both, inner, { x: 0, y: 0 }, false)).toHaveLength(1))
  expect(store.cardsOf(outer)).toHaveLength(2)
})

it('gives a guest a note with a box for a task', async () => {
  const store = await Store.open(await DB.open('clip-guest'))
  let [wall, id] = ['', '']
  store.edit((d) => {
    wall = d.add('wall', {})
    id = d.add('card', { wall, type: 'task', text: 'Call', task: 't1' })
  })
  let made: string[] = []
  store.edit((d) => (made = copy(store, d, [store.state.cards.get(id)!], wall, { x: 0, y: 0 }, true)))
  expect(store.state.cards.get(made[0]!)).toMatchObject({ type: 'note', text: '[ ] Call' })
  expect(store.state.cards.get(made[0]!)!.task).toBeFalsy()
})
