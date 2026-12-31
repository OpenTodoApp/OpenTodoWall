// Boards from elsewhere: a Milanote board through the extension's own code, with a stand-in for Milanote's page, then a
// canvas dropped on the wall, a zip Wall exported, a page of Markdown, and the templates of an empty wall.
//   make app
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { addressWith, boardAt, read } from '../../extension/milanote.js'
import { enter, HOME, start } from './server.mjs'

const shots = process.env.SHOTS
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}

// Pictures
let photos = []
const files = createServer((r, w) => {
  const photo = photos[Number(/^\/(\d)\.jpg/.exec(r.url)?.[1])]
  w.writeHead(photo ? 200 : 404, { 'Content-Type': 'image/jpeg' }).end(photo)
})
await new Promise((ok) => files.listen(0, '127.0.0.1', ok))
const address = `http://127.0.0.1:${files.address().port}`

// A board as Milanote's page has it
const BOARD = '1RoomBoard01'
const text = (...lines) => ({ type: 'doc', content: lines.map((l) => (typeof l === 'string' ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : l)) })
const head = (t) => ({ type: 'heading', content: [{ type: 'text', text: t }] })
const el = (elementType, parentId, x, y, content, section = 'CANVAS') => ({ elementType, location: { parentId, section, position: { x, y, index: y } }, content })
const photo = (n, parent, x, y, width, caption) =>
  el('IMAGE', parent, x, y, { width, image: { original: `${address}/${n}.jpg`, width: 800, height: n % 2 ? 1000 : 600 }, caption: text(caption) })
const first = {
  [BOARD]: el('BOARD', '1Home0000', 0, 0, { title: 'Living room' }),
  brief: el('CARD', BOARD, 2, 2, { width: 32, textContent: text(head('A room for evenings'), 'Low light, brass and deep blue. Nothing that glares.') }),
  col: el('COLUMN', BOARD, 38, 2, { title: 'Light', width: 34 }),
  p0: photo(0, 'col', 0, 1, 30, 'Over the table'),
  l1: el('CARD', 'col', 0, 2, { textContent: text('Two lamps below eye level.'), background: { space: 'HEX', value: '#ffd14d' } }, 'COLUMN'),
  p1: photo(1, BOARD, 76, 2, 30, 'The corner by the window'),
  p2: photo(2, BOARD, 110, 2, 36, 'Blue, but not navy'),
  gone: photo(9, BOARD, 110, 60, 30, ''),
  todo: el('TASK_LIST', BOARD, 2, 22, { title: 'This week', width: 32 }),
  t1: el('TASK', 'todo', 0, 1, { textContent: text('Measure the window'), isComplete: true }, 'LIST'),
  t2: el('TASK', 'todo', 0, 2, { textContent: text('Order fabric samples') }, 'LIST'),
  shop: el('LINK', BOARD, 110, 34, { width: 30, link: { url: 'https://example.com/lamps', title: 'Brass lamps' } }),
  c1: el('COLOR_SWATCH', BOARD, 76, 46, { color: { space: 'HEX', value: '#1f3a5f' }, width: 14 }),
  c2: el('COLOR_SWATCH', BOARD, 92, 46, { color: { space: 'HEX', value: '#b98a44' }, width: 14 }),
  rugs: el('BOARD', BOARD, 2, 44, { title: 'Rugs' }),
  line: el('LINE', BOARD, 0, 0, { start: { elementId: 'p2' }, end: { elementId: 'shop' }, lineLabel: 'like this' }),
}
const second = { rugs: first.rugs, r1: el('CARD', 'rugs', 2, 2, { textContent: text('Wool, two by three') }), r2: photo(0, 'rugs', 36, 2, 30, 'From the market') }

const app = await start({ OTW_ALLOW_PRIVATE: 'true' })
const errors = []
try {
  const context = await app.browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shots ? 2 : 1 })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = async (p, name) => shots && (await p.waitForTimeout(700), await p.screenshot({ path: `${shots}/${name}.png` }))
  const cards = () => page.evaluate(() => window.store.cardsOf(window.board.wall))

  for (const [w, h, css] of [[800, 600, '#e9c78a,#7a4a21'], [800, 1000, '#24405f,#d9a35b'], [800, 600, '#12263f,#4c7fae']]) {
    await page.setViewportSize({ width: w, height: h })
    await page.setContent(`<body style="margin:0;height:100vh;background:radial-gradient(circle at 30% 30%,${css})">`)
    photos.push(await page.screenshot({ type: 'jpeg', scale: 'css' }))
  }
  await page.setViewportSize({ width: 1280, height: 800 })

  // Milanote, as the extension reads it
  const asked = []
  await context.route('https://app.milanote.com/**', (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'text/html', body: '<title>Milanote</title>' })
    asked.push(`${url.pathname} ${url.searchParams.get('ids') ?? ''} ${url.searchParams.get('tokens') ?? ''}`)
    if (url.pathname.startsWith('/api/permissions/')) return route.fulfill({ json: { token: 'seen' } })
    return route.fulfill({ json: { elements: url.searchParams.get('ids') === BOARD ? first : second, comments: {} } })
  })
  const at = `https://app.milanote.com/${BOARD}/living-room?p=link`
  await page.goto(at)
  const board = await page.evaluate(read, boardAt(at))
  check('the extension reads the board and the boards in it', asked.length === 3 && asked[2] === '/api/boards rugs seen' && board.elements.r1, asked)
  const link = await addressWith(HOME, board)

  await enter(page, true)
  await page.goto(link)
  await page.getByRole('heading', { name: 'Add to a wall' }).waitFor()
  check('what came is said before anything is added', await page.getByText('14 cards, 4 pictures, 2 walls').count() === 1, await page.locator('.coming').innerText())
  check('the board is not left in the address', !page.url().includes('#'), page.url())
  await shot(page, 'bring-choose')
  const before = await page.evaluate(() => window.store.tops().length)
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByText('Living room: 14 cards added. 1 picture could not be fetched').waitFor()
  await shot(page, 'bring-milanote')
  const got = await cards()
  check('a Milanote board is a wall of its own', (await page.evaluate(() => window.store.tops().length)) === before + 1)
  check('its pictures are on this server', got.filter((c) => c.type === 'image' && c.picture.length === 64).length === 3, got.filter((c) => c.type === 'image'))
  check('a picture that is gone stays a link', got.some((c) => c.type === 'link' && c.url === `${address}/9.jpg`))
  const over = await page.evaluate(() => {
    const rects = window.store.cardsOf(window.board.wall).filter((c) => c.type !== 'zone').map((c) => window.board.rect(c))
    return rects.flatMap((a, i) => rects.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)).length
  })
  check('no card covers another that it did not cover there', over === 0, over)
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  await page.waitForFunction((n) => window.store.tops().length === n, before)
  check('one undo takes the whole board back', true)
  await page.evaluate(() => window.board.undo(true))

  // Out as Wall writes it, and in again
  await page.evaluate(() => window.board.open(window.store.tops().at(-1).id))
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /canvas/i }).click()])
  const drop = async (list) => {
    const files = list.map(({ name, body }) => ({ name, bytes: [...Buffer.from(body)] }))
    await page.evaluate((files) => {
      const d = new DataTransfer()
      for (const f of files) d.items.add(new File([new Uint8Array(f.bytes)], f.name))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: d, clientX: 640, clientY: 400, bubbles: true, cancelable: true }))
    }, files)
  }
  await page.evaluate(() => window.store.edit((d) => d.add('wall', { title: 'Desk' })))
  await page.evaluate(() => window.board.open(window.store.tops().at(-1).id))
  await drop([{ name: 'Living room.zip', body: readFileSync(await saved.path()) }])
  await page.getByText(/^Living room: 14 cards added\.\s*Undo$/).waitFor()
  const again = await page.evaluate(() => {
    const [door] = window.store.cardsOf(window.board.wall)
    const of = (wall) => window.store.cardsOf(wall).map((c) => `${c.type} ${c.x} ${c.y} ${c.color} ${c.picture}`).sort()
    return { type: door.type, cards: of(door.to) }
  })
  const was = got.map((c) => `${c.type} ${c.x} ${c.y} ${c.color} ${c.picture}`).sort()
  check('what Wall exports comes back as it was', again.type === 'wall' && JSON.stringify(again.cards) === JSON.stringify(was), [again.cards, was])

  const page1 = '# Trip\n\n## Before\n- [ ] Passport\n- [ ] Tickets\n\n## There\nWalk along the river.\n\n![the bridge](bridge.jpg)\n\n## After\nPrint two pictures.'
  await drop([{ name: 'trip.md', body: page1 }, { name: 'bridge.jpg', body: photos[2] }])
  await page.getByText('Trip: 7 cards added.').waitFor()
  await page.evaluate(() => window.board.open(window.store.cardsOf(window.board.wall).find((c) => window.store.state.walls.get(c.to)?.title === 'Trip').to))
  await shot(page, 'bring-page')
  check('a page is a wall with a column for each headline', (await cards()).filter((c) => c.type === 'zone').length === 3)

  await drop([{ name: 'broken.zip', body: 'nothing' }])
  await page.getByText('broken.zip could not be opened.').waitFor()
  check('a file that is broken is said to be', true)

  // Beginning
  await page.getByRole('button', { name: 'New wall' }).first().click()
  await shot(page, 'templates')
  await page.getByRole('button', { name: 'Brainstorm' }).click()
  await page.waitForFunction(() => window.store.linesOf(window.board.wall).length === 6)
  await shot(page, 'template')
  check('an empty wall begins from a template, and takes its name', (await page.evaluate(() => window.store.state.walls.get(window.board.wall).title)) === 'Brainstorm')
  await page.getByRole('button', { name: 'Duplicate this wall' }).click()
  await page.waitForFunction(() => window.store.state.walls.get(window.board.wall).title === 'Brainstorm, copy')
  check('a wall is duplicated with all that is on it', (await cards()).length === 7)

  if (shots) {
    const phone = await (await app.browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, colorScheme: 'dark', locale: 'it-IT' })).newPage()
    await phone.addInitScript(() => (window.wallTest = true))
    await phone.goto(link)
    await phone.getByLabel('Indirizzo email').fill('ada@example.com')
    await phone.getByLabel('Password').fill('correct horse battery')
    await phone.keyboard.press('Enter')
    await phone.getByRole('dialog').waitFor()
    await shot(phone, 'bring-choose-phone')
    await phone.getByRole('dialog').getByRole('button', { name: 'Aggiungi', exact: true }).click()
    await phone.getByText('Living room: 14 card').waitFor()
    await shot(phone, 'bring-milanote-phone')
  }
  check('no errors in the pages', !errors.length, errors)
} finally {
  await app.end()
  files.close()
}
process.exit(failed ? 1 : 0)
