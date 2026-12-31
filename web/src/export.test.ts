import 'fake-indexeddb/auto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DB } from './data/db'
import { Store } from './data/store'
import { fileName, zip } from './export'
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
