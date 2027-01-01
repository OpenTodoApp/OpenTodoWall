import { expect, it } from 'vitest'
import { t } from '../i18n'
import { badgeOf, BADGES, SIGNS } from './badge'

it('gives a wall without a colour one of its own, always the same', () => {
  const plain = { id: 'a-wall', icon: '', color: '' }
  expect(badgeOf(plain)).toEqual(badgeOf({ ...plain }))
  expect(badgeOf(plain).sign).toBe('wall')
  const colours = new Set(Array.from({ length: 200 }, (_, i) => badgeOf({ ...plain, id: `w${i}` }).colour))
  expect(colours.size).toBe(8)
})

it('shows what was chosen, and not what it does not know', () => {
  expect(badgeOf({ id: 'a', icon: 'music', color: 'red' })).toEqual({ sign: 'music', colour: 'red' })
  const odd = badgeOf({ id: 'a', icon: 'dragon', color: 'constructor' })
  expect(odd.sign).toBe('wall')
  expect(Object.keys(BADGES)).toContain(odd.colour)
})

it('has a name for every symbol', () => expect(t.signs.length).toBe(SIGNS.length))
