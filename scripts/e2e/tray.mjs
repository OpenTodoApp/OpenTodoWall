// What waits beside a wall, and the templates the owner makes.
//   make app
import { enter, hear, HOME, start } from './server.mjs'

const shots = process.env.SHOTS
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}

const app = await start()
const errors = []
try {
  const context = await app.browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB', deviceScaleFactor: shots ? 2 : 1 })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  hear(page, errors)
  const shot = async (p, name) => shots && (await p.waitForTimeout(500), await p.screenshot({ path: `${shots}/${name}.png` }))
  const on = () => page.evaluate(() => window.store.cardsOf(window.board.wall))
  const beside = () => page.evaluate(() => window.store.asideOf(window.board.wall))
  // A browser may answer before it has heard the last key: how many are on the wall, and beside it.
  const settled = (onIt, besideIt) =>
    page.waitForFunction(([a, b]) => window.store.cardsOf(window.board.wall).length === a && window.store.asideOf(window.board.wall).length === b, [onIt, besideIt])
  await enter(page, true)
  const tray = page.getByRole('complementary', { name: 'Unsorted' })

  await page.keyboard.press('u')
  await tray.getByLabel('Write or paste').fill('Ask Ada about the boat')
  await page.keyboard.press('Enter')
  await page.keyboard.type('https://example.com/harbour-tickets')
  await page.keyboard.press('Enter')
  await settled(0, 2)
  const waiting = await beside()
  check('words and links wait beside the wall, the last first', waiting.map((c) => `${c.type} ${c.text}`).join() === 'link harbour tickets,note Ask Ada about the boat', waiting)
  check('and are not on it', !(await on()).length)
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'dropped here')
    document.querySelector('.tray ul').dispatchEvent(Object.defineProperty(new Event('drop', { bubbles: true, cancelable: true }), 'dataTransfer', { value: data }))
  })
  check('what is dropped there waits too', (await beside()).length === 3)

  // To the wall: pressed, and dragged
  await tray.getByRole('button', { name: 'Put on the wall: dropped here' }).click()
  check('pressed, it goes on the wall', (await on()).map((c) => c.text).join() === 'dropped here' && (await beside()).length === 2)
  await page.evaluate(() => {
    window.heard = []
    for (const k of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'dragstart', 'dragend', 'drop', 'gotpointercapture', 'lostpointercapture', 'selectstart'])
      addEventListener(k, (e) => window.heard.push(`${k} ${Math.round(e.clientX)},${Math.round(e.clientY)} b${e.buttons} p${e.pointerId ?? ''} ${e.target.className || e.target.nodeName}`), true)
  })
  await tray.getByRole('button', { name: 'Put on the wall: Ask Ada' }).dragTo(page.locator('.stage'), { targetPosition: { x: 300, y: 300 } })
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).length === 2)
  await page.locator('[data-id]', { hasText: 'Ask Ada' }).waitFor()
  const at = await page.evaluate(() => {
    const c = window.store.cardsOf(window.board.wall).find((o) => o.text.startsWith('Ask'))
    const r = [...document.querySelectorAll('[data-id]')].find((e) => e.dataset.id === c.id).getBoundingClientRect()
    const s = document.querySelector('.stage').getBoundingClientRect()
    return { x: r.x + r.width / 2 - s.x, y: r.y + r.height / 2 - s.y }
  })
  check('dragged, it is where it was let go', Math.abs(at.x - 300) < 4 && Math.abs(at.y - 300) < 4, at)
  await shot(page, 'tray')

  // And back
  const heard = async (what) => console.log(what, JSON.stringify(await page.evaluate(() => window.heard.splice(0)), null, 1))
  await heard('the drag')
  const note = await page.locator('[data-id]', { hasText: 'Ask Ada' }).boundingBox()
  const to = await tray.boundingBox()
  await page.mouse.move(note.x + 30, note.y + 15)
  await page.mouse.down()
  await page.mouse.move(to.x - 60, to.y + 300, { steps: 6 })
  await page.mouse.move(to.x + 60, to.y + 300, { steps: 6 })
  check('the tray shows that it takes it', (await page.locator('.tray.takes').count()) === 1)
  await shot(page, 'tray-takes')
  await heard('pressed and moved')
  await page.mouse.up()
  await heard('let go')
  if (!(await page.evaluate(() => window.store.asideOf(window.board.wall).length === 2))) {
    await page.mouse.move(note.x + 30, note.y + 15)
    await page.mouse.down()
    await page.mouse.move(to.x - 60, to.y + 300, { steps: 3 })
    await page.mouse.move(to.x + 60, to.y + 300, { steps: 3 })
    await page.mouse.up()
    await heard('once more')
  }
  await settled(1, 2)
  check('a card dragged there waits again', (await beside())[0]?.text === 'Ask Ada about the boat' && (await on()).length === 1)
  await page.locator('.stage').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await settled(2, 1)
  check('and one undo puts it back', (await on()).length === 2)
  await page.keyboard.press('/')
  await page.keyboard.type('tickets')
  await page.locator('.find li', { hasText: 'harbour tickets' }).click()
  check('what waits is found', await tray.isVisible())

  // Templates
  await page.evaluate(() => window.store.edit((d) => d.wall(window.board.wall, { title: 'Trip', icon: 'plane', color: 'blue' })))
  await page.getByRole('button', { name: 'Colour, symbol and more' }).click()
  await page.getByRole('button', { name: 'Save as a template' }).click()
  await page.getByText('Saved among your templates.').waitFor()
  check('a template is not among the walls', (await page.evaluate(() => window.store.tops().length)) === 1)
  await page.getByRole('button', { name: 'New wall' }).first().click()
  await shot(page, 'own-template')
  await page.locator('.templates').getByRole('button', { name: 'Trip' }).click()
  await page.waitForFunction(() => window.store.cardsOf(window.board.wall).length === 2)
  const begun = await page.evaluate(() => window.store.state.walls.get(window.board.wall))
  check('an empty wall begins from it, with its name and look', begun.title === 'Trip' && begun.icon === 'plane' && !begun.template, begun)
  check('and what waited stays with the first', !(await beside()).length)
  await page.goto(`${HOME}/walls`)
  await page.getByRole('heading', { name: 'Your templates' }).waitFor()
  await shot(page, 'home-templates')
  await page.getByRole('button', { name: 'More for Trip' }).last().click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.waitForFunction(() => !window.store.templates().length)
  check('it is deleted like a wall', !(await page.getByRole('heading', { name: 'Your templates' }).count()))

  // On a phone
  const phone = await (await app.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark', locale: 'it-IT', deviceScaleFactor: shots ? 2 : 1 })).newPage()
  phone.setDefaultTimeout(8000)
  hear(phone, errors, 'phone: ')
  await phone.addInitScript(() => (window.wallTest = true))
  await phone.goto(HOME)
  await phone.getByLabel('Indirizzo email').fill('ada@example.com')
  await phone.getByLabel('Password').fill('correct horse battery')
  await phone.keyboard.press('Enter')
  await phone.waitForFunction(() => window.board?.wall)
  await phone.getByRole('button', { name: 'Altro', exact: true }).click()
  await phone.getByRole('button', { name: 'Da sistemare' }).click()
  await phone.getByLabel('Scrivi o incolla').fill('Comprare la crema')
  await phone.keyboard.press('Enter')
  await phone.getByRole('button', { name: 'Metti sul muro: Comprare la crema' }).waitFor()
  await shot(phone, 'tray-phone')
  const count = await phone.evaluate(() => window.store.cardsOf(window.board.wall).length)
  await phone.getByRole('button', { name: 'Metti sul muro: Comprare la crema' }).click()
  check('on a phone too, and it goes to the end of the page', (await phone.evaluate(() => window.store.cardsOf(window.board.wall).length)) === count + 1)
  await phone.getByText('Comprare la crema').first().waitFor()
} catch (e) {
  failed++
  console.error(e)
  if (shots) for (const c of app.browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/failed-${p.viewportSize().width}.png` }).catch(() => {})
} finally {
  await app.end()
}
check('no errors in the browser', !errors.length, errors)
process.exit(failed ? 1 : 0)
