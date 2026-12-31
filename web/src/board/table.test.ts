import { expect, it, vi } from 'vitest'
import { asCsv, asMarkdown, layOut, pastedTable, tableIn, textOf, withTables } from './table'

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
  measureText: (t: string) => ({ width: t.length * 8 }),
} as never)

it('takes cells from a spreadsheet, and leaves words with a tab alone', () => {
  expect(pastedTable('a\tb\r\n"two\nlines"\t"say ""hi"""\r\n')).toBe('a\tb\ntwo lines\tsay "hi"')
  expect(pastedTable('func main() {\n\treturn\n}')).toBeNull()
  expect(pastedTable('one line')).toBeNull()
})

it('goes to Markdown and back', () => {
  const text = 'Lamp\tPrice\nMoon | Sun\t40'
  expect(pastedTable(asMarkdown(text))).toBe(text)
  expect(withTables(`Before\n\n${asMarkdown(text)}\n\nAfter`)).toEqual([
    { words: 'Before\n' },
    { table: text },
    { words: '\nAfter' },
  ])
  expect(withTables('a | b\n\n---\nc')).toEqual([{ words: 'a | b\n\n---\nc' }])
})

it('reads CSV with either sign, and writes one that runs nothing', () => {
  expect(tableIn('\uFEFFa;b\n1,5;"x;y"\n')).toBe('a\tb\n1,5\tx;y')
  expect(tableIn('a,b\n'.repeat(500))).toBeNull()
  expect(asCsv('a\tb\n=1+1\t-5')).toBe("\uFEFFa,b\r\n'=1+1,-5\r\n")
  expect(asCsv('+HYPERLINK("x")\t@a')).toContain("'+HYPERLINK")
})

it('keeps no empty row or column, and fills the width of the card', () => {
  const rows = [
    ['a', '', 'b'],
    ['', '', ''],
    ['1', '', '2 '],
  ]
  expect(textOf(rows)).toBe('a\tb\n1\t2')
  const { columns, rows: laid, height } = layOut('Name\tPrice\nx\t4 €\ny', 300)
  expect(columns.reduce((a, c) => a + c.w, 0)).toBeCloseTo(300)
  expect([columns[0]!.number, columns[1]!.number]).toEqual([false, true])
  expect(laid.at(-1)!.y + laid.at(-1)!.h).toBe(height)
})
