// Uses the built app as a person does, on two devices, with the server going away in between.
//   make e2e
import { deflateSync, crc32 } from 'node:zlib'
import { mkdirSync, readFileSync } from 'node:fs'
import { revisit, ENGINE, enter, HOME, OWNER, start, watch, hear } from './server.mjs'

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}

/** A picture of one colour, as a PNG file. */
function png(w, h, [r, g, b]) {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from([r, g, b]))])
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const data = deflateSync(Buffer.concat(Array(h).fill(row)))
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', data), part('IEND', Buffer.alloc(0))])
}
const FILES = [
  ['sea', 600, 400, [10, 70, 120]],
  ['rust', 400, 600, [150, 55, 30]],
  ['moss', 500, 500, [90, 106, 53]],
].map(([name, w, h, c]) => ({ name: `${name}.png`, mimeType: 'image/png', buffer: png(w, h, c) }))

const app = await start()
const errors = []
const listen = (page, where) => {
  hear(page, errors, `${where}: `)
  // For a screenshot Playwright adds a stylesheet of its own to the page, which the page's policy refuses in WebKit.
  const expected = new RegExp(`Failed to load resource|ERR_CONNECTION|EventSource|interactive-widget|/news\\?me=${shots && ENGINE === 'webkit' ? '|Refused to apply a stylesheet' : ''}`)
  page.on('console', (m) => m.type() === 'error' && !expected.test(m.text()) && errors.push(`${where}: ${m.text()}`))
}
try {
  const first = await app.browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB', acceptDownloads: true })
  const page = await first.newPage()
  page.setDefaultTimeout(6000)
  listen(page, 'computer')
  const shot = async (p, name) => {
    if (!shots) return
    await p.waitForTimeout(350)
    await p.screenshot({ path: `${shots}/${name}.png` })
  }
  await page.goto(`${HOME}/#code=${OWNER.code}`)
  await page.getByLabel('Code').waitFor()
  check('a link with the code fills it in', (await page.getByLabel('Code').inputValue()) === OWNER.code)
  check('and the address no longer has it', !(await page.evaluate(() => location.hash)))
  await shot(page, 'setup')
  await enter(page, true, true)
  await shot(page, 'welcome')
  check('the welcome has ways to support Wall', (await page.getByRole('dialog').locator('a').evaluateAll((l) => l.map((a) => a.host))).join() === 'buymeacoffee.com,github.com,github.com')
  await page.getByRole('button', { name: 'Open my wall' }).click()
  await page.waitForTimeout(300)
  await revisit(page)
  await page.waitForFunction(() => window.board?.wall)
  check('and does not come back', !(await page.getByRole('dialog').count()))
  const cards = () => page.evaluate(() => window.store.cardsOf(window.board.wall).map(({ type, x, y, w, h, text, colors, color }) => ({ type, x, y, w, h, text, colors, color })))
  const screen = (test) =>
    page.evaluate((src) => {
      const { board, store } = window
      const c = store.cardsOf(board.wall).find(new Function('c', `return ${src}`))
      const { x, y, z } = board.cam
      const h = c.h || document.querySelector(`[data-id="${c.id}"]`)?.offsetHeight || 60
      const left = document.querySelector('.stage').getBoundingClientRect().left
      return { x: left + x + (c.x + c.w / 2) * z, y: y + (c.y + h / 2) * z, w: c.w * z, h: h * z }
    }, test)
  const sent = () => page.waitForFunction(async () => !(await window.store.db.outbox(1)).length && !(await window.store.db.pictures()).length, null, { polling: 100 })
  const rest = () => page.waitForTimeout(700)
  check('a new account has a wall', (await page.locator('.name').textContent()) === 'My wall')

  // Writing
  await page.mouse.dblclick(300, 250)
  await page.keyboard.type('# Trip\n- ferry\nbread\n\n[ ] book the boat\npack')
  await shot(page, 'writing')
  await page.keyboard.press('Escape')
  let all = await cards()
  check('a list goes on by itself, and ends with an empty line', all[0]?.text === '# Trip\n- ferry\n- bread\n[ ] book the boat\n[ ] pack', all)
  await page.getByRole('checkbox', { name: 'pack' }).click()
  check('a box is ticked', (await cards())[0].text.endsWith('[x] pack'))
  await page.mouse.dblclick(700, 650)
  await page.keyboard.press('Escape')
  check('an empty note goes away', (await cards()).length === 1)

  // Pictures
  await page.locator('input[type=file]').setInputFiles(FILES)
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).length === 4)
  all = await cards()
  check('three pictures, with their colours and shapes', all.filter((c) => c.type === 'image' && c.colors.length).length === 3 && all.some((c) => c.w === 320 && c.h === 213), all)
  await sent()

  // Moving, connecting, undoing
  await page.keyboard.press('Escape')
  await page.keyboard.press('0')
  await rest()
  const sea = await screen("c.text === 'sea'")
  await page.mouse.move(sea.x, sea.y)
  await page.mouse.down()
  await page.mouse.move(sea.x - 30, sea.y + 60, { steps: 5 })
  await page.mouse.up()
  const moved = (await cards()).find((c) => c.text === 'sea')
  check('a card is dragged', moved.y > all.find((c) => c.text === 'sea').y, moved)
  await page.keyboard.press('Control+z')
  await rest()
  check('and goes back', (await cards()).find((c) => c.text === 'sea').y === all.find((c) => c.text === 'sea').y)
  await page.keyboard.press('Control+Shift+z')
  await rest()
  check('and forth', (await cards()).find((c) => c.text === 'sea').y === moved.y)
  const from = await screen("c.text === 'sea'")
  const to = await screen("c.text === 'moss'")
  await page.mouse.click(from.x, from.y)
  await page.mouse.move(from.x + from.w / 2, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  check('two cards are connected', (await page.evaluate(() => window.store.linesOf(window.board.wall).length)) === 1)
  await page.mouse.click(from.x, from.y)
  await page.getByRole('button', { name: 'Take its colours' }).click()
  check('a palette from a picture', (await cards()).some((c) => c.type === 'palette' && c.colors.length))

  // A section, tidying
  await page.keyboard.press('Control+a')
  await page.locator('.bar').getByRole('button', { name: 'Section' }).click()
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await page.keyboard.press('t')
  await rest()
  await page.waitForTimeout(400)
  all = await cards()
  const zone = all.find((c) => c.type === 'zone')
  check('a section holds what is in it when tidied', zone?.text === 'Ideas' && all.every((c) => c === zone || (c.x > zone.x && c.x + c.w < zone.x + zone.w && c.y > zone.y)), all)
  await shot(page, 'wall')

  // Columns
  const outside = await page.evaluate(() => window.board.wall)
  await page.evaluate(() => {
    let id
    window.store.edit((d) => {
      id = d.add('wall', { title: 'Columns' })
      for (const [i, text] of ['Todo', 'Done'].entries()) d.add('card', { type: 'zone', size: 'column', text, wall: id, x: i * 340, y: 0, w: 314, h: 130 })
      for (const [i, text] of ['one', 'two', 'three'].entries()) d.add('card', { type: 'note', text, wall: id, x: 22, y: 20 + i / 10, w: 200, z: i })
    })
    window.board.open(id)
  })
  await rest()
  await page.waitForTimeout(300)
  const order = async (x) => (await cards()).filter((c) => c.type === 'note' && c.x === x).sort((a, b) => a.y - b.y).map((c) => c.text).join()
  check('a column puts its cards in order, as wide as it is', (await order(22)) === 'one,two,three' && (await cards()).every((c) => c.type === 'zone' || c.w === 270), await cards())
  const point = (text) => page.evaluate((text) => {
    const r = [...document.querySelectorAll('[data-id]')].find((e) => e.textContent.trim() === text).getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }, text)
  const drag = async (from, to) => {
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 6 })
    await page.waitForTimeout(250)
    await page.mouse.up()
    await page.waitForTimeout(350)
  }
  const [two, three] = [await point('two'), await point('three')]
  await drag(three, [two[0], two[1] - 12])
  check('a card dragged between two others stays there', (await order(22)) === 'one,three,two', await cards())
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(350)
  check('and goes up with the arrows', (await order(22)) === 'three,one,two', await cards())
  const scale = await page.evaluate(() => window.board.cam.z)
  await drag(await point('one'), [(await point('two'))[0] + 340 * scale, (await point('three'))[1]])
  check('a card goes to the next column, and the gap closes', (await order(22)) === 'three,two' && (await order(362)) === 'one', await cards())
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const was = await point('two')
  await drag(was, [was[0] + 340 * scale, was[1]])
  const went = await point('two')
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForTimeout(350)
  const back = await point('two')
  check('with less motion too, one undo shows it where it was', went[0] - was[0] > 300 * scale && Math.hypot(back[0] - was[0], back[1] - was[1]) < 2, [was, went, back])
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => window.board.select([window.store.cardsOf(window.board.wall).find((c) => c.text === 'one').id]))
  const tall = async (text) => (await cards()).find((c) => c.text === text).h
  const [before1] = [await tall('Done')]
  await page.keyboard.press('n')
  await page.keyboard.type('four')
  await page.keyboard.press('Enter')
  await page.keyboard.type('and more')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(350)
  check('a new note goes under the one selected, and the column grows', (await order(362)) === 'one,four\nand more' && (await tall('Done')) > before1, await cards())
  await shot(page, 'columns')

  // Pictures: cropped, named, seen large
  {
  const back = await page.evaluate(() => window.board.wall)
  await page.evaluate((to) => window.board.open(to), outside)
  await rest()
  const sea = () => page.evaluate(() => {
    const c = [...window.store.state.cards.values()].find((c) => c.text === 'sea' && !c.gone)
    return { ...c }
  })
  const first0 = await sea()
  await page.evaluate((id) => window.board.select([id]), first0.id)
  const bar = page.getByRole('toolbar', { name: 'Edit' })
  await bar.getByRole('button', { name: 'Crop' }).click()
  await page.waitForTimeout(700)
  const corner = await page.locator('.crop-se').boundingBox()
  const whole = await page.locator('.crop').boundingBox()
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await page.mouse.down()
  await page.mouse.move(whole.x + whole.width / 2, whole.y + whole.height / 2, { steps: 4 })
  await page.mouse.up()
  await shot(page, 'crop')
  await bar.getByRole('button', { name: 'Done' }).click()
  await page.waitForTimeout(500)
  const cut = await sea()
  check('a picture is cropped where it is', cut.crop.split(' ').every((n, i) => Math.abs(n - [0, 0, 0.5, 0.5][i]) < 0.01) && Math.abs(cut.w * 2 - first0.w) < 3 && cut.x === first0.x, cut)
  await bar.getByRole('button', { name: 'Caption' }).click()
  await page.keyboard.type('The sea at **six**')
  await page.keyboard.press('Enter')
  await rest()
  check('and has words under it', (await page.locator(`[data-id="${first0.id}"] .caption`).innerText()) === 'The sea at six' && (await sea()).h === cut.h)
  await page.keyboard.press('Space')
  await page.waitForTimeout(500)
  check('the space bar shows it large', (await page.getByRole('dialog', { name: 'The sea at six' }).count()) === 1)
  await shot(page, 'look')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(800)
  const other = await page.locator('.look').getAttribute('aria-label')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  check('the arrows go to the next one, and the wall stays there', other !== 'The sea at six' && !(await page.locator('.look').count()) && (await page.evaluate(() => window.board.chosen[0].text)) === other, other)
  for (let i = 0; i < 2; i++) await page.evaluate(() => window.board.undo())
  await page.waitForTimeout(600)
  check('and two undos take both back', !(await sea()).crop && !(await sea()).caption && (await sea()).w === first0.w)
  await page.evaluate((to) => window.board.open(to), back)
  await rest()
  }

  // Arranging, and a card that stays
  {
    const last = (await cards()).filter((c) => c.type === 'note').slice(-2)
    const ids = await page.evaluate((texts) => window.store.cardsOf(window.board.wall).filter((c) => texts.includes(c.text)).map((c) => c.id), last.map((c) => c.text))
    await page.evaluate((id) => window.board.select([id]), ids[0])
    const bar = page.getByRole('toolbar', { name: 'Edit' })
    await bar.getByRole('button', { name: 'Arrange' }).click()
    await bar.getByRole('button', { name: 'Lock' }).click()
    await page.waitForTimeout(200)
    const where = () => page.evaluate((id) => { const c = window.store.state.cards.get(id); return [c.x, c.y, c.locked, c.gone].join() }, ids[0])
    const was = await where()
    const r = await page.locator(`[data-id="${ids[0]}"]`).boundingBox()
    await page.mouse.move(r.x + 20, r.y + 12)
    await page.mouse.down()
    await page.mouse.move(r.x + 120, r.y + 140, { steps: 4 })
    await page.mouse.up()
    await page.evaluate((id) => window.board.select([id]), ids[0])
    await page.keyboard.press('Delete')
    check('a locked card is not moved, nor deleted', was.endsWith('true,false') && (await where()) === was, [was, await where()])
    await page.waitForTimeout(150) // the bar goes with the selection, a frame later
    await page.mouse.click(r.x + 20, r.y + 12)
    await bar.getByRole('button', { name: 'Unlock' }).click()
    check('until a press and Unlock', (await where()).endsWith('false,false'))
  }

  // Marks in words
  await page.keyboard.press('Escape')
  await page.keyboard.press('n')
  await page.keyboard.type('a bold word, and ')
  await page.keyboard.press('Control+b')
  await page.keyboard.type('more')
  await page.keyboard.press('Control+b')
  await page.evaluate(() => document.activeElement.setSelectionRange(2, 6))
  await page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name: 'Italic' }).click()
  await page.evaluate(() => {
    document.activeElement.setSelectionRange(9, 13)
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'https://open-todo.app/')
    // Firefox leaves out the data of a ClipboardEvent made by a script.
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    document.activeElement.dispatchEvent(Object.defineProperty(paste, 'clipboardData', { value: clipboardData }))
  })
  await shot(page, 'marks')
  await page.keyboard.press('Escape')
  await rest()
  const marked = (await cards()).find((c) => c.text.startsWith('a '))
  check('marks by key, by button, and an address pasted on a word', marked?.text === 'a *bold* [word](https://open-todo.app/), and **more**', marked)
  const seen = page.locator('.card-note', { hasText: 'word' })
  check('the note shows them', (await seen.innerText()).replace(/\s+/g, ' ').trim() === 'a bold word, and more' && (await seen.locator('em').innerText()) === 'bold' && (await seen.locator('a').getAttribute('href')) === 'https://open-todo.app/')
  await page.evaluate((outside) => {
    const id = window.board.wall
    window.board.open(outside)
    window.store.edit((d) => d.wall(id, { gone: true }))
  }, outside)
  await rest()

  // Drawing
  await page.keyboard.press('d')
  await page.mouse.move(1000, 200)
  await page.mouse.down()
  for (let i = 0; i < 12; i++) await page.mouse.move(1000 + i * 9, 200 + Math.sin(i) * 25)
  await page.mouse.up()
  await page.keyboard.press('Escape')
  check('a drawing', (await cards()).some((c) => c.type === 'ink'))
  {
    const inks = () => page.evaluate(() => window.store.cardsOf(window.board.wall).filter((c) => c.type === 'ink').map((c) => `${c.color} ${c.stroke}`).sort().join())
    const before = await inks()
    await page.keyboard.press('Escape')
    await page.keyboard.press('d')
    const pens = page.getByRole('toolbar', { name: 'Draw' })
    await pens.getByRole('button', { name: 'Blue' }).click()
    await pens.getByRole('button', { name: 'Highlighter' }).click()
    const line = async (y) => {
      await page.mouse.move(700, y)
      await page.mouse.down()
      await page.mouse.move(900, y + 10, { steps: 8 })
      await page.mouse.up()
    }
    await line(500)
    check('a pen has colours and widths', (await inks()).includes('blue marker'), await inks())
    await shot(page, 'pen')
    await pens.getByRole('button', { name: 'Eraser' }).click()
    await page.mouse.move(800, 440)
    await page.mouse.down()
    await page.mouse.move(800, 560, { steps: 12 })
    await page.mouse.up()
    check('and a rubber takes a line away', (await inks()) === before, [before, await inks()])
    await pens.getByRole('button', { name: 'Done' }).click()
  }

  // A table
  const before = (await cards()).length
  const table = async () => (await cards()).find((c) => c.type === 'table')
  await page.keyboard.press('b')
  await page.keyboard.type('Lamp')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Price')
  await page.keyboard.press('Enter')
  await page.keyboard.type('40')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.type('Moon')
  await shot(page, 'table-writing')
  await page.keyboard.press('Escape')
  check('a table, without what was left empty', (await table())?.text === 'Lamp\tPrice\nMoon\t40', await table())
  await page.keyboard.press('Control+z')
  check('and one undo takes it back', !(await table()) && (await cards()).length === before)
  const paste = (text) =>
    page.evaluate((text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      const paste = new Event('paste', { bubbles: true, cancelable: true })
      // Firefox leaves out the data of a ClipboardEvent made by a script.
      document.activeElement.dispatchEvent(Object.defineProperty(paste, 'clipboardData', { value: data }))
    }, text)
  await paste('Lamp\tPrice\tWhere\r\nMoon\t40 €\t"Over the\ntable"\r\nSun\t1,250 €\tHall\r\n')
  check('cells from a spreadsheet are a table', (await table())?.text === 'Lamp\tPrice\tWhere\nMoon\t40 €\tOver the table\nSun\t1,250 €\tHall', await table())
  await page.keyboard.press('Enter')
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Shift+Tab')
  await paste('Star\t5\nComet\t6')
  await page.keyboard.press('Escape')
  check('and cells pasted into a table go on from there', (await table())?.text.includes('\tStar') || (await table())?.text.includes('Star\t5'), await table())
  await rest()
  await shot(page, 'table')
  const [csv] = await Promise.all([page.waitForEvent('download'), page.locator('.bar').getByRole('button', { name: 'Download' }).click()])
  check('and it is saved for a spreadsheet', readFileSync(await csv.path(), 'utf8').startsWith('\uFEFFLamp,Price'))
  await page.keyboard.press('Escape')

  // A link
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'https://example.com/a-place-to-stay')
    dispatchEvent(Object.defineProperty(new Event('paste', { bubbles: true }), 'clipboardData', { value: data }))
  })
  check('a pasted address is a link', (await cards()).some((c) => c.type === 'link' && c.text === 'a place to stay'))

  // A wall in a wall
  await page.keyboard.press('0')
  await rest()
  await page.locator('.tools').getByRole('button', { name: 'Wall', exact: true }).click()
  await page.keyboard.type('Kitchen')
  await page.keyboard.press('Enter')
  const outer = await page.evaluate(() => window.board.wall)
  await page.keyboard.press('Enter')
  await page.waitForFunction((w) => window.board.wall !== w, outer)
  await shot(page, 'empty')
  await page.keyboard.press('n')
  await page.keyboard.type('Oak and brass')
  await page.keyboard.press('Escape')
  await page.locator('input[type=file]').setInputFiles(FILES.slice(0, 2))
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).length === 3)
  await rest()
  await page.mouse.move(640, 400)
  await page.keyboard.down('Control')
  for (let i = 0; i < 40 && (await page.evaluate(() => window.board.wall)) !== outer; i++) {
    await page.mouse.wheel(0, 40)
    await page.waitForTimeout(30)
  }
  check('zooming out of a wall leads to the one around it', (await page.evaluate(() => window.board.wall)) === outer)
  await shot(page, 'left')
  for (let i = 0; i < 40 && (await page.evaluate(() => window.board.wall)) === outer; i++) {
    await page.mouse.wheel(0, -40)
    await page.waitForTimeout(30)
  }
  await page.keyboard.up('Control')
  check('and zooming in goes back into it', (await page.evaluate(() => window.board.wall)) !== outer)
  await page.goBack()
  await sent()

  await page.getByRole('button', { name: 'Tidy up', exact: true }).hover()
  check('a button under the mouse says its name and its key', (await page.locator('.tip').textContent()) === 'Tidy upT')
  // In a narrow window the tools have no room for their words.
  await page.mouse.move(640, 300)
  await page.setViewportSize({ width: 1000, height: 800 })
  const upload = page.locator('.tools').getByRole('button', { name: 'Upload' })
  await upload.hover()
  await page.waitForTimeout(500)
  check('and so does one whose words are hidden', !(await upload.locator('.label').isVisible()) && (await page.locator('.tip').textContent()) === 'Upload')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.mouse.move(640, 300)

  // Searching
  await page.keyboard.press('/')
  await page.keyboard.type('oak')
  check('words are found on another wall', (await page.locator('.find li').count()) === 1 && (await page.locator('.find li small').textContent()) === 'Kitchen')
  await page.locator('.find input').fill('blue')
  check('and a colour by its name', (await page.locator('.find li').count()) >= 2)
  await page.locator('.find input').fill('kitchen')
  // As it is laid out: the field may still be growing into its place.
  const sign = await page.locator('.find li > .badge').first().evaluate((e) => [e.offsetWidth, e.offsetHeight])
  check("a wall's symbol is a square", sign.join() === '34,34', sign)
  await page.locator('.find input').fill('blue')
  await shot(page, 'find')
  await page.keyboard.press('Escape')

  // Doing anything, and all the walls
  {
    const field = page.locator('.find input')
    await page.keyboard.press('Control+k')
    await page.keyboard.type('kitch')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Kitchen')
    check('a wall is opened by the first letters of its name', !(await field.isVisible()))
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'My wall')
    await page.keyboard.press('Control+k')
    await page.keyboard.type('all w')
    await page.keyboard.press('Enter')
    await page.locator('.home').waitFor()
    const names = () => page.locator('.tile b').allTextContents()
    const painted = () => page.evaluate(() => {
      const c = document.querySelector('.tile canvas')
      return new Set(c.getContext('2d').getImageData(0, 0, c.width, c.height).data).size > 20
    })
    await page.waitForTimeout(700)
    check('the walls are all there, as they are', page.url().endsWith('/walls') && (await names())[0] === 'My wall' && (await painted()), await names())
    await shot(page, 'walls')
    const many = (await names()).length
    await page.locator('.tile').first().hover()
    await page.getByRole('button', { name: 'More for My wall' }).click()
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'My wall, copy')
    await page.keyboard.press('w')
    await page.getByRole('button', { name: 'More for My wall', exact: true }).click()
    await page.getByRole('button', { name: 'Pin', exact: true }).click()
    await page.waitForTimeout(100)
    check('a pinned wall comes before the one just made', (await names()).slice(0, 2).join() === 'My wall,My wall, copy', await names())
    await page.getByRole('button', { name: 'More for My wall, copy' }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.waitForTimeout(100)
    check('and a wall goes away from there', (await names()).length === many, await names())
    await page.locator('.tile').first().hover()
    await page.getByRole('button', { name: 'More for My wall', exact: true }).click()
    await page.getByRole('radio', { name: 'Purple' }).click()
    await page.getByRole('radio', { name: 'Music' }).click()
    await shot(page, 'sign')
    const signed = () => page.evaluate(() => window.store.recent()[0].wall)
    check('a wall takes a colour and a symbol', (await signed()).color === 'purple' && (await signed()).icon === 'music', await signed())
    await page.keyboard.press('Escape')
    check('and Escape closes only that', !(await page.locator('.wall-menu').count()) && (await page.locator('.home').count()) === 1)
    await page.locator('.tile .open').first().click()
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'My wall' && !document.querySelector('.home'))
    await page.waitForTimeout(600)
    await sent()
  }

  // Copying, cutting, and moving to another wall
  {
    const [pairs, other] = await page.evaluate(() => {
      const { store } = window
      let ids = []
      store.edit((d) => {
        const [wall, to] = [d.add('wall', { title: 'Pairs' }), d.add('wall', { title: 'Other' })]
        const a = d.add('card', { wall, text: 'copied **one**', x: 0, y: 0, w: 240 })
        const b = d.add('card', { wall, text: '[ ] two', x: 300, y: 0, w: 240, z: 1 })
        d.add('line', { wall, a, b, text: 'then' })
        d.add('card', { wall, type: 'wall', to, x: 0, y: 300, w: 300, h: 220, z: 2 })
        ids = [wall, to]
      })
      return ids
    })
    const on = (wall) => page.evaluate((w) => ({
      cards: window.store.cardsOf(w).filter((c) => c.type !== 'wall').map((c) => ({ id: c.id, text: c.text, x: c.x, y: c.y })).sort((a, b) => a.x - b.x),
      lines: window.store.linesOf(w).map((l) => l.text),
    }), wall)
    const see = async (wall) => {
      await page.keyboard.press('Control+k')
      await page.keyboard.type(await page.evaluate((w) => window.store.state.walls.get(w).title, wall))
      await page.keyboard.press('Enter')
      await page.waitForFunction((w) => window.board.wall === w, wall)
      await rest()
    }
    const pick = (wall) => page.evaluate((w) => window.board.select(window.store.cardsOf(w).filter((c) => c.type !== 'wall').map((c) => c.id)), wall)
    // Playwright's WebKit has no clipboard under its keys: there the same events come from here, with what was copied last.
    await page.evaluate(() => {
      const held = (types) => ({ get types() { return Object.keys(types) }, files: [], items: [], getData: (t) => types[t] ?? '', setData: (t, v) => (types[t] = v) })
      const keep = (e) => (window.carried = Object.fromEntries([...e.clipboardData.types].map((t) => [t, e.clipboardData.getData(t)])))
      for (const name of ['copy', 'cut']) addEventListener(name, keep)
      window.clipboard = (name) => {
        const event = new Event(name, { bubbles: true, cancelable: true })
        document.activeElement.dispatchEvent(Object.defineProperty(event, 'clipboardData', { value: held(name === 'paste' ? window.carried : {}) }))
      }
    })
    const clipboard = (name, key) =>
      ENGINE === 'webkit' ? page.evaluate((n) => window.clipboard(n), name) : page.keyboard.press(`Control+${key}`)
    await see(pairs)
    await pick(pairs)
    await clipboard('copy', 'c')
    await see(other)
    await clipboard('paste', 'v')
    await page.waitForTimeout(200)
    const copied = await on(other)
    check('cards are copied to another wall with the lines between them', copied.cards.length === 2 && copied.lines.join() === 'then' && copied.cards[1].x - copied.cards[0].x === 300, copied)
    check('and the first ones stay', (await on(pairs)).cards.length === 2)
    await clipboard('cut', 'x')
    await page.waitForTimeout(400)
    check('cut, they go', (await on(other)).cards.length === 0)
    await see(pairs)
    await clipboard('paste', 'v')
    await page.waitForTimeout(200)
    const back = await on(pairs)
    check('and pasted they are the same cards', back.cards.length === 4 && copied.cards.every((c) => back.cards.some((b) => b.id === c.id)) && back.lines.length === 2, back)
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(400)

    await page.evaluate(() => window.board.fit())
    await rest()
    const first = (await on(pairs)).cards[0].id
    await page.evaluate((id) => window.board.select([id]), first)
    const spot = (id) => page.evaluate((id) => {
      const r = document.querySelector(`[data-id="${id}"]`).getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }, id)
    const door = await page.evaluate((w) => window.store.cardsOf(w).find((c) => c.type === 'wall').id, pairs)
    const [from, to] = [await spot(first), await spot(door)]
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x - 20, to.y, { steps: 6 })
    await page.mouse.move(to.x, to.y)
    // With the next frame
    const takes = page.locator('.card.takes')
    await takes.waitFor().catch(() => {})
    check('a wall shows that it takes the card', (await takes.count()) === 1)
    await shot(page, 'takes')
    await page.mouse.up()
    await page.waitForTimeout(400)
    check('a card dropped on a wall goes there', (await on(other)).cards[0]?.id === first && (await page.locator('.toast').textContent()).includes('Moved to Other'), await on(other))
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(400)
    check('and one undo brings it back with its line', (await on(pairs)).cards.length === 2 && (await on(pairs)).lines.length === 1)

    {
      // In the middle of the curve between the two cards
      const mid = await page.evaluate((w) => {
        const [l] = window.store.linesOf(w)
        const box = (id) => document.querySelector(`[data-id="${id}"]`).getBoundingClientRect()
        const [a, b] = [box(l.a), box(l.b)]
        return { x: (a.right + b.left) / 2, y: (a.y + a.height / 2 + b.y + b.height / 2) / 2 }
      }, pairs)
      await page.mouse.click(mid.x, mid.y)
      await page.getByRole('button', { name: 'Red', exact: true }).click()
      await page.getByRole('button', { name: 'Dashed' }).click()
      await page.getByRole('button', { name: 'One arrow' }).click()
      await shot(page, 'line')
      const [l] = await page.evaluate((w) => window.store.linesOf(w), pairs)
      check('a line has a colour, dashes and two arrows', l.color === 'red' && l.style === 'dashed' && l.ends === 'both' && l.text === 'then', l)
      await page.getByRole('button', { name: 'The other way' }).click()
      check('and goes the other way', (await page.evaluate((w) => window.store.linesOf(w)[0].a, pairs)) === l.b)
      await page.mouse.click(400, 650)
    }

    await pick(pairs)
    await page.keyboard.press('Control+k')
    await page.keyboard.type('move to')
    await page.keyboard.press('Enter')
    await page.getByRole('combobox', { name: 'Move to a wall' }).waitFor()
    await page.keyboard.type('oth')
    await shot(page, 'move-to')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    const sentThere = await on(other)
    check('and some are sent to a wall by its name', sentThere.cards.length === 2 && sentThere.lines.length === 1, sentThere)
    // The menu where the pointer is
    {
      const item = (name) => page.getByRole('menuitem', { name, exact: true })
      await page.evaluate(() => window.board.fit())
      await rest()
      await page.mouse.click(400, 600, { button: 'right' })
      await item('Note').waitFor()
      check('the menu of the wall has what can be put on it', (await item('Cut').count()) === 0 && (await item('Tidy up').count()) === 1)
      await shot(page, 'menu-wall')
      await item('Note').click()
      await page.keyboard.type('from the menu')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(250)
      const made = (await on(pairs)).cards.find((c) => c.text === 'from the menu')
      const at = made && (await spot(made.id))
      check('a note is where the menu was asked for', at && Math.hypot(at.x - 400, at.y - 600) < 130, at)
      await page.mouse.click(at.x, at.y, { button: 'right' })
      await shot(page, 'menu-card')
      await page.getByRole('menuitemradio', { name: 'Yellow' }).click()
      await page.mouse.click(at.x, at.y, { button: 'right' })
      await item('Copy').click()
      await clipboard('paste', 'v')
      await page.waitForTimeout(200)
      const two = (await on(pairs)).cards.filter((c) => c.text === 'from the menu')
      check('a card gets its paper and is copied from its menu', two.length === 2 && (await page.evaluate((ids) => ids.every((id) => window.store.state.cards.get(id).color === 'yellow'), two.map((c) => c.id))), two)
      await page.mouse.click(at.x, at.y, { button: 'right' })
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('Escape')
      check('Escape closes it, and the card stays selected', (await page.locator('.context').count()) === 0 && (await page.evaluate(() => window.board.selected.size)) === 1)
    }
    await page.evaluate(([a, b]) => window.store.edit((d) => [a, b].forEach((w) => d.wall(w, { gone: true }))), [pairs, other])
    await see(await page.evaluate(() => [...window.store.state.walls.values()].find((w) => w.title === 'My wall' && !w.gone).id))
    await sent()
  }

  // Without a network
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForTimeout(600)
  await revisit(page)
  await page.waitForFunction(() => window.store?.state.cards.size > 5)
  await page.waitForTimeout(3600) // the small pictures are copied once the app has been still for a while
  await app.stop()
  await revisit(page)
  await page.locator('.name').waitFor()
  await page.waitForTimeout(500)
  check('the app opens without its server', (await page.locator('.name').textContent()) === 'My wall')
  await page.keyboard.press('Escape')
  await page.keyboard.press('0')
  await rest()
  const loaded = await page.evaluate(() => [...document.querySelectorAll('.card-image img')].map((i) => i.naturalWidth))
  check('with its pictures', loaded.length > 0 && loaded.every(Boolean), loaded)
  await page.keyboard.press('n')
  await page.keyboard.type('Written on the ferry')
  await page.keyboard.press('Escape')
  await page.getByText('Offline. Changes are kept').waitFor()
  await shot(page, 'offline')
  await app.again()
  const second = await app.browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, ...(ENGINE !== 'firefox' && { isMobile: true }), hasTouch: true, locale: 'it-IT', colorScheme: 'dark' })
  const phone = await second.newPage()
  phone.setDefaultTimeout(6000)
  await watch(phone)
  listen(phone, 'phone')
  await phone.goto(HOME)
  await phone.getByLabel('Indirizzo email').fill('ada@example.com')
  await phone.getByLabel('Password').fill('correct horse battery')
  await shot(phone, 'signin-phone')
  await phone.keyboard.press('Enter')
  await phone.getByText('Written on the ferry').waitFor({ timeout: 15_000 })
  check('what was written without a network arrives on the phone', true)
  await shot(phone, 'phone')

  // The phone's page
  await phone.locator('.page').getByText('Written on the ferry').click()
  await phone.locator('textarea').fill('Written on the ferry, twice')
  await phone.locator('.trail').click({ position: { x: 5, y: 5 } })
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).some((c) => c.text.endsWith('twice')))
  check('and what the phone writes arrives here by itself', true)
  // A tool on the page of a wall goes to the wall, and the note is ready to be written.
  await phone.getByRole('button', { name: 'Nota', exact: true }).click()
  await phone.keyboard.type('dal foglio')
  await phone.keyboard.press('Escape')
  const fromPage = await phone.evaluate(() => window.store.cardsOf(window.board.wall).find((c) => c.text === 'dal foglio')?.id)
  check('a note begun on the page takes what is typed', !!fromPage && !(await phone.locator('.page').count()))
  await phone.evaluate((id) => window.store.edit((d) => d.card(id, { gone: true })), fromPage)
  await phone.waitForTimeout(600)
  await shot(phone, 'phone-wall')
  // Only Chromium takes the touches of a test.
  if (ENGINE === 'chromium') {
    const hand = await second.newCDPSession(phone)
    const touch = (type, y) => hand.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 20, y }] : [] })
    const at = () => phone.evaluate(() => window.board.cam.y)
    await touch('touchStart', 600)
    for (let y = 585; y > 450; y -= 15) await touch('touchMove', y)
    await touch('touchEnd')
    const left = await at()
    await phone.waitForTimeout(300)
    check('the wall goes on for a moment after a finger', (await at()) < left - 20, [left, await at()])
    await phone.waitForTimeout(900)
    await phone.evaluate(() => window.board.fit())
    await phone.waitForTimeout(700)
    const spot = await phone.evaluate(() => {
      const card = [...document.querySelectorAll('.card-note')].find((c) => c.textContent.includes('ferry, twice'))
      const r = card.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    await hand.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [spot] })
    await phone.waitForTimeout(650)
    await hand.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    check('a finger that stays on a card opens its menu', await phone.getByRole('menuitem', { name: 'Duplica' }).isVisible())
    await shot(phone, 'phone-menu')
    await phone.keyboard.press('Escape')
  }
  await phone.getByRole('button', { name: 'Muri' }).click()
  await shot(phone, 'phone-side')

  // Going back in time
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'History' }).click()
  const range = page.locator('.time input')
  await page.waitForFunction(() => document.querySelector('.time input')?.max > 8)
  const now = await cards()
  await range.fill('4')
  await page.waitForTimeout(700)
  await shot(page, 'history')
  await page.getByRole('button', { name: 'Go back to this' }).click()
  const then = await cards()
  check('the wall goes back to what it was', then.length < now.length && then.length > 0, [now.length, then.length])
  await page.locator('.toast button').click()
  check('and that can be undone', JSON.stringify(await cards()) === JSON.stringify(now))

  // Taking it out
  const take = async (name) => {
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()])
    return [d.suggestedFilename(), readFileSync(await d.path())]
  }
  const [zipName, zip] = await take('JSON Canvas')
  check('JSON Canvas comes with its pictures and the walls inside', zipName === 'My wall.zip' && ['My wall.canvas', 'Kitchen.canvas', 'pictures/'].every((n) => zip.includes(n)))
  const [picName, pic] = await take('Picture (PNG)')
  check('the wall is saved as a picture', picName === 'My wall.png' && pic.length > 20_000, pic.length)
  const [pdfName, pdf] = await take('PDF')
  check('a PDF has a page for each wall, and the way from one to the other', pdfName === 'My wall.pdf' && /\/Type\/Pages\/Count [2-9]/.test(pdf.toString('latin1')) && pdf.includes('/Dest['), pdf.length)
  const [pagesName, pages] = await take('Markdown')
  check('Markdown comes with its pictures', pagesName === 'My wall.zip' && ['My wall.md', 'Kitchen.md', 'pictures/'].every((n) => pages.includes(n)))
  if (shots) (await import('node:fs')).writeFileSync(`${shots}/export.pdf`, pdf)
  if (shots) (await import('node:fs')).writeFileSync(`${shots}/export.zip`, zip), (await import('node:fs')).writeFileSync(`${shots}/export.png`, pic)

  // Leaving
  await sent()
  const walled = new URL(page.url()).pathname
  await page.keyboard.press('Shift+?')
  await page.getByRole('heading', { name: 'Keyboard', level: 1 }).waitFor()
  const sections = page.getByRole('navigation', { name: 'Sections' })
  const section = async (name) => {
    await sections.getByRole('link', { name, exact: true }).click()
    await page.getByRole('heading', { name, level: 1 }).waitFor()
    await shot(page, `settings-${name.toLowerCase()}`)
  }
  await section('Appearance')
  const ground = () => page.evaluate(() => getComputedStyle(document.querySelector('.settings')).backgroundColor)
  const light = await ground()
  await page.getByRole('radio', { name: 'Dark' }).check()
  const dark = await ground()
  await revisit(page)
  await page.getByRole('heading', { name: 'Appearance' }).waitFor()
  check('dark is chosen and stays', dark !== light && (await ground()) === dark, [light, dark])
  await page.getByRole('radio', { name: 'System' }).check()
  check('and given back to the device', (await ground()) === light)
  await section('About')
  check('About says where to get help and how to support Wall', (await page.locator('.about a').count()) === 7)
  await section('Account')
  await page.getByRole('button', { name: 'Change name' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Ada L.')
  await page.keyboard.press('Enter')
  await page.locator('.side').getByText('Ada L.').waitFor()
  await page.getByRole('button', { name: 'Change email address' }).click()
  await page.getByLabel('New email address').fill('ada@example.org')
  await page.getByLabel('Password now').fill('not this one')
  await page.keyboard.press('Enter')
  await page.getByRole('alert').waitFor()
  check('another address takes the password', (await page.getByRole('dialog').count()) === 1)
  await page.getByRole('button', { name: 'Cancel' }).click()
  // Another language opens the page again, which Playwright's WebKit does not always finish (see revisit).
  const again = () => ENGINE === 'webkit' && revisit(page)
  await page.getByLabel('Language').selectOption('Italiano')
  await again()
  await page.getByRole('heading', { name: 'Profilo' }).waitFor()
  await page.getByLabel('Lingua').selectOption('')
  await again()
  await page.getByRole('heading', { name: 'Profile' }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Settings' }).first().click()
  await sections.getByRole('link', { name: 'Claude and agents' }).waitFor()
  await shot(page, 'settings-phone')
  await page.getByRole('button', { name: 'Back to the wall' }).click()
  check('the settings are left for the wall one was on', new URL(page.url()).pathname === walled, page.url())
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${HOME}/settings/account`)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByLabel('Password', { exact: true }).waitFor()
  const left = await page.evaluate(
    () => new Promise((ok) => (indexedDB.open('wall').onsuccess = (e) => (e.target.result.transaction('held').objectStore('held').count().onsuccess = (c) => ok(c.target.result)))),
  )
  check('signing out leaves nothing on the device', left === 0, left)
} catch (e) {
  failed++
  console.error(e)
  if (shots) for (const c of app.browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/failed-${p.viewportSize().width}.png` }).catch(() => {})
} finally {
  await app.end()
}
check('no errors in the browser', !errors.length, errors)
process.exit(failed ? 1 : 0)
