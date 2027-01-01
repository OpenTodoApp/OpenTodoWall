import 'fake-indexeddb/auto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DB } from './data/db'
import { Store } from './data/store'
import { asPages, fileName, zip } from './export'
import type { Source } from './board/paint'
import type { Pictures } from './data/pictures'
import { pdf } from './pdf'
import { find } from './find'

it('writes a zip that others open', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'wall-')), 'a.zip')
  const files = new Map([
    ['Città.canvas', new TextEncoder().encode('{}')],
    ['pictures/a.png', new Uint8Array(300).fill(7)],
  ])
  const bytes = await new Promise<ArrayBuffer>((ok) => {
    const r = new FileReader()
    r.onload = () => ok(r.result as ArrayBuffer)
    r.readAsArrayBuffer(zip(files))
  })
  writeFileSync(path, new Uint8Array(bytes))
  const read = `import sys,zipfile
z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), *[f'{i.filename}={i.file_size}' for i in z.infolist()])`
  const said = execFileSync('python3', ['-I', '-c', read, path], { env: { ...process.env, PYTHONIOENCODING: 'utf8' } })
  expect(said.toString().trim()).toBe('None Città.canvas=2 pictures/a.png=300')
})

it('makes names that every system takes', () => {
  expect(fileName('../a/b: "c"')).toBe('a b c')
  expect(fileName(' ?? ')).toBe('Wall')
})

it('finds words without accents, colours by name, and nothing in a deleted wall', async () => {
  const s = await Store.open(await DB.open('find'))
  let gone = ''
  s.edit((d) => {
    const wall = d.add('wall', { title: 'Kitchen' })
    gone = d.add('wall', { title: 'Old' })
    d.add('card', { wall, text: 'Caffè in the garden' })
    d.add('card', { wall, type: 'image', text: 'sea', colors: ['#0a4678'] })
    d.add('card', { wall: gone, text: 'caffe too' })
  })
  s.edit((d) => d.wall(gone, { gone: true }))
  const texts = (q: string, color?: string) => find(s, q, color).map((f) => f.text)
  expect(texts('GARDEN caffe')).toEqual(['Caffè in the garden'])
  expect(texts('blu')).toEqual(['sea'])
  expect(texts('', '#054372')).toEqual(['sea'])
  expect(texts('tea')).toEqual([])
})

const textOf = (b: Blob) =>
  new Promise<string>((ok) => {
    const r = new FileReader()
    r.onload = () => ok(r.result as string)
    r.readAsText(b, 'latin1')
  })

const pen = { measureText: (s: string) => ({ width: s.length * 7 }) }
HTMLCanvasElement.prototype.getContext = (() => pen) as never

it('writes a wall as Markdown, read section by section', async () => {
  const s = await Store.open(await DB.open('pages'))
  let wall = ''
  s.edit((d) => {
    wall = d.add('wall', { title: 'House' })
    const c = (x: number, y: number, more: object) => d.add('card', { wall, x, y, w: 200, h: 80, ...more })
    c(0, 0, { type: 'note', text: '# Idea\n**Green** walls\n[x] paint' })
    c(0, 200, { type: 'link', text: 'Lamps', url: 'https://example.com/a(b) c' })
    c(0, 400, { type: 'zone', text: 'Later', w: 400, h: 300 })
    c(20, 460, { type: 'table', text: 'Lamp\tPrice\nMoon\t40' })
  })
  const source = { cards: (id: string) => s.cardsOf(id), lines: () => [], title: () => 'House' } as unknown as Source
  const { blob, kind } = await asPages(wall, source, {} as Pictures)
  expect(kind).toBe('md')
  expect(await textOf(blob)).toBe(
    '# House\n\n### Idea\n**Green** walls\n- [x] paint\n\n[Lamps](https://example.com/a%28b%29%20c)\n\n## Later\n\n| Lamp | Price |\n| --- | --- |\n| Moon | 40 |\n',
  )
})

it('writes a PDF whose table says where everything is', async () => {
  const page = {
    w: 300,
    h: 200,
    pictures: [
      { jpeg: new Uint8Array([255, 216, 255, 217]), px: [1, 1] as [number, number], x: 0, y: 0, w: 300, h: 200 },
    ],
    words: [
      { text: 'Caffè “40 €”', x: 10, y: 20, w: 80, size: 12 },
      { text: 'Żółć 日本語', x: 10, y: 40, w: 80, size: 12 },
    ],
    links: [
      { x: 0, y: 0, w: 10, h: 10, to: 'https://example.com/a) /JS(x' },
      { x: 0, y: 0, w: 10, h: 10, to: 1 },
    ],
  }
  const file = await textOf(pdf([page, { ...page, links: [] }], 'Città', (t) => t.length / 2))
  const [, table] = /startxref\n(\d+)/.exec(file)!
  const rows = file.slice(Number(table)).match(/^\d{10} 00000 n /gm)!
  expect(rows.length).toBeGreaterThan(10)
  rows.forEach((row, i) => expect(file.slice(Number(row.slice(0, 10)))).toMatch(new RegExp(`^${i + 1} 0 obj`)))
  // An address cannot end its own string and say something else to the reader.
  expect(file).toContain('/URI(https://example.com/a%29%20/JS%28x)')
  // Letters the plain font has go in it, the others in the one that only says what they are.
  expect(file).toContain('<43616666e820933430208094> Tj')
  expect(file).toContain('<017b00f301420107002065e5672c8a9e> Tj')
})
