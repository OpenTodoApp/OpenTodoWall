// Tasks from OpenTodo and articles from Read on a wall, with a small server that stands for both.
//   make app
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { addressFor, originOf, pressed } from '../../extension/add.js'
import { revisit, ENGINE, enter, HOME, start, hear } from './server.mjs'

const shots = process.env.SHOTS
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}

const tasks = new Map(
  [
    ['t1', 'Call the carpenter', '2027-01-08'],
    ['t2', 'Fabric samples for the curtains', '2027-01-04'],
    ['t3', 'Measure the window', ''],
  ].map(([id, title, date]) => [id, { id, title, due: date ? { date } : null, completed_at: null }]),
)
const kept = [
  { id: 1, url: 'https://example.com/lights', title: 'Low lights: lighting a room without glare', source: 'The Lamp', marks: [{ quote: 'A light below one metre makes everything above it look larger.' }] },
  { id: 2, url: 'https://example.com/blue', title: 'How a cyanotype was made', source: 'Paper', marks: [] },
]
const others = createServer(async (r, w) => {
  if (r.url === '/lamp.png') return w.writeHead(200, { 'Content-Type': 'image/png' }), w.end(readFileSync('web/public/icon-192.png'))
  let body = ''
  for await (const part of r) body += part
  const { pathname } = new URL(r.url, 'http://x')
  const say = (v, status = 200) => (w.writeHead(status, { 'Content-Type': 'application/json' }), w.end(JSON.stringify(v)))
  if (r.headers.authorization !== 'Bearer good') return say({}, 401)
  if (pathname === '/api/v1/me') return say({ user: { name: 'Ada' }, auth: { scope: 'full' }, encryption: { enabled: false } })
  if (pathname === '/api/v1/status') return say({ me: { name: 'Ada' } })
  if (pathname === '/api/v1/projects') return say({ projects: [{ id: 'p1', name: 'House' }] })
  if (pathname === '/api/v1/memory') return say({ kept })
  if (pathname === '/api/v1/apps') return say({ apps: [{ app: 'opentodo', url: address }, { app: 'family', url: 'https://family.example.com' }] })
  const id = pathname.split('/')[4]
  if (id) {
    const t = tasks.get(id)
    if (t && r.method === 'PATCH') Object.assign(t, JSON.parse(body))
    return t ? say(t) : say({}, 404)
  }
  if (r.method === 'POST') {
    const t = { id: `t${tasks.size + 1}`, due: null, completed_at: null, ...JSON.parse(body) }
    tasks.set(t.id, t)
    return say(t, 201)
  }
  say({ tasks: [...tasks.values()] })
})
await new Promise((ok) => others.listen(0, '127.0.0.1', ok))
const address = `http://127.0.0.1:${others.address().port}`

const app = await start({ OTW_ALLOW_PRIVATE: 'true' })
const errors = []
const until = async (test) => {
  for (let i = 0; i < 60; i++) {
    if (test()) return true
    await new Promise((ok) => setTimeout(ok, 100))
  }
  return false
}
try {
  const first = await app.browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' })
  const page = await first.newPage()
  page.setDefaultTimeout(6000)
  hear(page, errors)
  const shot = async (p, name) => {
    if (!shots) return
    await p.waitForTimeout(350)
    await p.screenshot({ path: `${shots}/${name}.png` })
  }
  const cards = () => page.evaluate(() => window.store.cardsOf(window.board.wall).map(({ type, text, task, done, due, url }) => ({ type, text, task, done, due, url })))
  await enter(page, true)
  check('nothing of the other apps before they are connected', !(await page.getByRole('button', { name: 'Task', exact: true }).count()))

  // Connecting
  await page.getByRole('button', { name: 'Account' }).click()
  const row = (name) => page.locator('.apps > li', { hasText: name })
  for (const name of ['OpenTodo', 'Read']) {
    await row(name).getByRole('button', { name: 'Connect' }).click()
    await row(name).getByLabel('Address').fill(address)
    if (name === 'OpenTodo') {
      await row(name).getByLabel('Token').fill('bad')
      await page.keyboard.press('Enter')
      await row(name).getByRole('alert').waitFor()
      await shot(page, 'family-connect')
      check('a wrong token is said', (await row(name).getByRole('alert').textContent()).includes('token'))
    }
    await row(name).getByLabel('Token').fill('good')
    await page.keyboard.press('Enter')
    await row(name).getByRole('button', { name: 'Disconnect' }).waitFor()
  }
  await page.getByLabel('New tasks go to').selectOption('House')
  const others = page.getByRole('navigation', { name: 'Your other apps' }).getByRole('link')
  await others.nth(2).waitFor()
  const there = await others.evaluateAll((all) => all.map((a) => `${a.ariaLabel} ${a.href}`))
  check('the other apps are a press away', JSON.stringify(there) === JSON.stringify([`OpenTodo ${address}/`, 'OpenTodo Family https://family.example.com/', `OpenTodo Read ${address}/`]), there)
  await shot(page, 'family-connected')
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'About' }).click()
  await shot(page, 'family-about')
  check('About says where to get help and how to support Wall', (await page.locator('.about a').count()) === 6)
  await page.getByRole('button', { name: 'Close' }).click()

  // From the shelf
  await page.getByRole('button', { name: 'Tasks and articles' }).click()
  await page.getByText('Fabric samples for the curtains').waitFor()
  await page.locator('.shelf li button').first().dragTo(page.locator('.stage'), { targetPosition: { x: 60, y: 300 } })
  let all = await cards()
  check('a task is dragged from the shelf', all.length === 1 && all[0].task === 't2' && all[0].due === '2027-01-04', all)
  await page.locator('.shelf').getByText('Measure the window').click()
  await page.getByRole('tab', { name: 'Articles' }).click()
  await page.locator('.shelf').getByText('Low lights').click()
  await page.locator('.shelf .quote').click()
  all = await cards()
  check('an article is a link, and what was highlighted a note', all.some((c) => c.url === kept[0].url) && all.some((c) => c.type === 'note' && c.text.includes('one metre')), all)

  // On the wall
  await page.locator('.stage').getByRole('checkbox', { name: 'Measure the window' }).click()
  check('a task ticked on the wall is done in OpenTodo', await until(() => tasks.get('t3').completed_at))
  await page.keyboard.press('Escape')
  await page.keyboard.press('k')
  await page.keyboard.type('Order the lamps')
  await page.keyboard.press('Enter')
  check('a task written on the wall is made in OpenTodo', await until(() => [...tasks.values()].some((t) => t.title === 'Order the lamps' && t.project_id === 'p1')), [...tasks.values()])
  await page.keyboard.press('Escape')
  await page.keyboard.press('n')
  await page.keyboard.type('# Curtains\n[ ] Hem them\nWash them')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Make tasks' }).click()
  all = await cards()
  check('a list becomes tasks', all.some((c) => c.type === 'note' && c.text === '# Curtains') && ['Hem them', 'Wash them'].every((n) => all.some((c) => c.type === 'task' && c.text === n)), all)
  check('and they are in OpenTodo', await until(() => [...tasks.values()].some((t) => t.title === 'Wash them')))
  await page.evaluate(() => window.board.fit())
  await page.waitForTimeout(500)
  await shot(page, 'family-wall')

  // Changed in OpenTodo: a change on the wall makes the server look again, and so does each minute
  Object.assign(tasks.get('t2'), { title: 'Linen samples', completed_at: Date.now() })
  await page.locator('.stage').getByRole('checkbox', { name: 'Hem them' }).click()
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).some((c) => c.text === 'Linen samples' && c.done))
  check('what changes in OpenTodo changes on the wall', true)

  // Claude and the command line
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'New token' }).click()
  const command = await page.locator('.made code').textContent()
  await shot(page, 'family-token')
  const bearer = /Bearer (otw_[\w-]+)/.exec(command)?.[1]
  const mcp = (method, params = {}) =>
    fetch(`${HOME}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }).then((r) => r.json())
  const wall = await page.evaluate(() => window.board.wall)
  await mcp('tools/call', { name: 'add_cards', arguments: { wall, section: 'Lamps', cards: [{ text: 'Paper' }, { text: 'Brass', color: 'yellow' }] } })
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).some((c) => c.text === 'Brass'))
  check('what Claude writes appears by itself', true)
  await page.locator('.apps > li', { hasText: 'Claude' }).last().getByRole('button', { name: 'Delete' }).click()
  await page.locator('.apps').getByText('Not used yet').or(page.locator('.apps').getByText('Last used')).waitFor({ state: 'detached' })
  check('a deleted token opens nothing', (await mcp('tools/list')).error?.code === 'signed_out')

  // From the browser
  check('the extension takes what was pressed', originOf('wall.example.org/x') === 'https://wall.example.org' &&
    pressed({ srcUrl: 'https://a.b/c.png', mediaType: 'image' }, { url: 'https://a.b/' }).picture === 'https://a.b/c.png' &&
    pressed({ linkUrl: 'https://a.b/d', linkText: 'D' }).title === 'D' && pressed({ selectionText: 'words' }, { url: 'https://a.b/' }).text === 'words')
  await page.goto(addressFor(HOME, { url: 'https://example.com/shade', title: 'A shade for the lamp' }))
  await page.getByRole('heading', { name: 'Add to a wall' }).waitFor()
  await shot(page, 'family-add')
  check('nothing is added before the person says so', !(await cards()).some((c) => c.url === 'https://example.com/shade'))
  await page.getByRole('button', { name: 'Add', exact: true }).last().click()
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).some((c) => c.url === 'https://example.com/shade'))
  check('a page from the browser goes on the wall', !new URL(page.url()).pathname.includes('add'), page.url())
  await page.goto(addressFor(HOME, { picture: `${address}/lamp.png`, url: 'https://example.com/lamp' }))
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).some((c) => c.type === 'image' && c.url === 'https://example.com/lamp'))
  check('a picture from the browser, with its page', true)

  const phone = await (await app.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark', locale: 'it-IT' })).newPage()
  phone.setDefaultTimeout(6000)
  hear(phone, errors)
  await phone.addInitScript(() => (window.wallTest = true))
  // Where a box on the page is, in every frame until it is ticked
  await phone.addInitScript(() => {
    window.places = []
    const look = () => {
      const box = document.querySelector('.page [aria-label="Order the lamps"]')
      const y = box && Math.round(box.getBoundingClientRect().y + document.querySelector('.page').scrollTop)
      if (box?.ariaChecked === 'true') return
      if (box && !window.places.includes(y)) window.places.push(y)
      requestAnimationFrame(look)
    }
    look()
  })
  await phone.goto(HOME)
  await phone.getByLabel('Indirizzo email').fill('ada@example.com')
  await phone.getByLabel('Password').fill('correct horse battery')
  await phone.keyboard.press('Enter')
  await phone.waitForFunction(() => window.board?.wall)
  await phone.getByRole('checkbox', { name: 'Order the lamps' }).click()
  const places = await phone.evaluate(() => window.places)
  check('the page is there at once, and does not move under the finger', places.length === 1, places)
  check('ticked on the phone, done in OpenTodo', await until(() => [...tasks.values()].find((t) => t.title === 'Order the lamps').completed_at),
    { tasks: [...tasks.values()].filter((t) => t.title === 'Order the lamps'), phone: await phone.evaluate(() => [...window.store.state.cards.values()].filter((c) => c.text === 'Order the lamps').map((c) => [c.done, c.task, window.store.state.at(c.id, 'done')])) })
  await shot(phone, 'family-phone')
  await phone.getByRole('button', { name: 'Muri' }).first().click()
  await shot(phone, 'family-phone-side')
  await phone.getByRole('button', { name: 'Informazioni' }).click()
  await shot(phone, 'family-phone-about')
  await phone.getByRole('button', { name: 'Chiudi' }).click()
  await phone.locator('.veil').click({ position: { x: 380, y: 400 } })
  await phone.getByRole('button', { name: 'Condividi', exact: true }).click()
  await phone.getByRole('button', { name: 'Task e articoli' }).click()
  await phone.getByText('Call the carpenter').waitFor()
  await shot(phone, 'family-phone-shelf')
  await phone.getByText('Call the carpenter').click()
  check('added from the shelf on the phone', await phone.evaluate(() => window.store.cardsOf(window.board.wall).some((c) => c.task === 't1')))

  // Shared from another app of the phone: it sends a form, which the service worker takes. Safari has no such menu.
  if (ENGINE !== 'webkit') {
    await phone.evaluate(() => navigator.serviceWorker.ready)
    await revisit(phone)
    await phone.waitForFunction(() => window.board?.wall && navigator.serviceWorker.controller)
    await phone.evaluate(async () => {
      const form = Object.assign(document.createElement('form'), { method: 'POST', action: '/add', enctype: 'multipart/form-data' })
      const text = Object.assign(document.createElement('input'), { name: 'text', value: 'Lampada https://example.com/shared' })
      const files = Object.assign(document.createElement('input'), { type: 'file', name: 'pictures' })
      const list = new DataTransfer()
      list.items.add(new File([await (await fetch('/icon-192.png')).blob()], 'lampada.png', { type: 'image/png' }))
      files.files = list.files
      form.append(text, files)
      document.body.append(form)
      form.submit()
    })
    await phone.getByRole('heading', { name: 'Aggiungi a un muro' }).waitFor()
    await phone.locator('.coming img').waitFor()
    await shot(phone, 'family-phone-share')
    await phone.getByRole('dialog').getByRole('button', { name: 'Aggiungi', exact: true }).click()
    await phone.waitForFunction(() => {
      const all = window.store.cardsOf(window.board.wall)
      return all.some((c) => c.url === 'https://example.com/shared') && all.some((c) => c.text === 'lampada')
    })
    check('a picture and a link shared on the phone', true)
  }
  check('no errors in the page', !errors.length, errors)
} finally {
  await app.end()
  others.close()
}
process.exit(failed ? 1 : 0)
