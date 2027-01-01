import { describe, expect, it } from 'vitest'
import { bare, begin, BOLD, fromHTML, ITALIC, link, literal, mark, marked, runsOf, STRIKE } from './inline'
import { breakLines, LOOKS } from './text'

/** What is selected stands between two bars. */
const at = (s: string) => {
  const [a, b = '', c] = s.split('|')
  return c === undefined
    ? { text: a! + b, from: a!.length, to: a!.length }
    : { text: a! + b + c, from: a!.length, to: a!.length + b.length }
}
const as = ({ text, from, to }: { text: string; from: number; to: number }) =>
  `${text.slice(0, from)}|${from === to ? '' : `${text.slice(from, to)}|`}${text.slice(to)}`

describe('marks', () => {
  it('are read, also one in another', () => {
    expect(runsOf('a **b *c*** ~~d~~')).toEqual([
      { text: 'a ' },
      { text: 'b ', bold: true },
      { text: 'c', bold: true, italic: true },
      { text: ' ' },
      { text: 'd', strike: true },
    ])
    expect(runsOf('***x*** _y_ __z__').filter((r) => r.text.trim())).toEqual([
      { text: 'x', bold: true, italic: true },
      { text: 'y', italic: true },
      { text: 'z', bold: true },
    ])
  })
  it('are letters where they mean nothing', () => {
    for (const s of [
      '2 * 3 * 4',
      '2*3*4',
      'snake_case_name',
      '* a',
      '**',
      '****',
      '** a **',
      'a *b',
      '[x] (y)',
      '[a](javascript:b)',
      '~',
      'C:\\dir',
    ])
      expect(bare(s)).toBe(s)
    expect(bare('\\*a\\*')).toBe('*a*')
  })
  it('name an address, or show it', () => {
    expect(runsOf('[the **site**](https://a.example/x_(y)) https://b.example/a_b_c.')).toEqual([
      { text: 'the ', url: 'https://a.example/x_(y)' },
      { text: 'site', bold: true, url: 'https://a.example/x_(y)' },
      { text: ' ' },
      { text: 'https://b.example/a_b_c', url: 'https://b.example/a_b_c' },
      { text: '.' },
    ])
  })
  it('take no time in a line made to take it', () => {
    const start = performance.now()
    for (const s of ['*a', '[', '_a ', '**a*', '[a](https://']) runsOf(s.repeat(5000).slice(0, 5000))
    expect(performance.now() - start).toBeLessThan(1500)
  })
  it('break into lines with the words', () => {
    const lines = breakLines('one **two three** four', 100, LOOKS, (s) => s.length * 10)
    expect(lines.map((l) => l.runs)).toEqual([
      [{ text: 'one ' }, { text: 'two', bold: true }],
      [{ text: 'three', bold: true }, { text: ' four' }],
    ])
  })
  it('are written for words of elsewhere', () => {
    expect(literal('2*3 and *this*')).toBe('2\\*3 and \\*this\\*')
    expect(marked(' so *it* is ', { bold: true })).toBe(' **so \\*it\\* is** ')
    expect(bare(marked('a] b', { url: 'https://a.example/(x)' }))).toBe('a] b')
  })
})

describe('writing', () => {
  it('marks what is selected, and takes it away', () => {
    expect(as(mark(at('a |b c| d'), BOLD))).toBe('a **|b c|** d')
    expect(as(mark(at('a **|b c|** d'), BOLD))).toBe('a |b c| d')
    expect(as(mark(at('a |**b c**| d'), BOLD))).toBe('a |b c| d')
    expect(as(mark(at('a **|b|** d'), ITALIC))).toBe('a ***|b|*** d')
    expect(as(mark(at('a ***|b|*** d'), ITALIC))).toBe('a **|b|** d')
    expect(as(mark(at('a wo|rd d'), STRIKE))).toBe('a ~~|word|~~ d')
    expect(as(mark(at('a **word|** d'), BOLD))).toBe('a **word**| d')
    expect(as(mark(at('a | d'), BOLD))).toBe('a **|** d')
    expect(mark(at('|- a\n- b|'), BOLD).text).toBe('- **a**\n- **b**')
    expect(mark(mark(at('|- a\n- b|'), BOLD), BOLD).text).toBe('- a\n- b')
  })
  it('makes links', () => {
    expect(as(link(at('see |it| now')))).toBe('see [it](|) now')
    expect(link(at('see |it| now'), 'https://a.example').text).toBe('see [it](https://a.example) now')
    expect(as(link(at('|https://a.example|')))).toBe('[|](https://a.example)')
  })
  it('begins lines', () => {
    expect(as(begin(at('a\nb| c'), '# '))).toBe('a\n# b| c')
    expect(as(begin(at('a\n# b| c'), '# '))).toBe('a\nb| c')
    expect(begin(at('|a\n- b|'), '[ ] ').text).toBe('[ ] a\n[ ] b')
  })
  it('keeps the look of what was copied from a page', () => {
    expect(
      fromHTML(
        '<b style="font-weight:normal"><h2>Lamps</h2><p>A <span style="font-weight:700">brass</span> one, <a href="https://a.example/">here</a>.</p><ul><li><p>low</p></li><li><em>dim</em></li></ul></b>',
      ),
    ).toBe('# Lamps\n\nA **brass** one, [here](https://a.example/).\n- low\n- *dim*')
    expect(fromHTML('<p>only words</p><p>https://a.example</p>')).toBeNull()
  })
})
