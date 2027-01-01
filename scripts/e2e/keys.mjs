// The wall without a mouse: where the Tab key goes, and what a screen reader is told.
import { start, enter, hear } from './server.mjs'

let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}
const app = await start()
const errors = []
try {
  const page = await (await app.browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' })).newPage()
  page.setDefaultTimeout(6000)
  hear(page, errors)
  await enter(page, true)
  await page.evaluate(() => {
    window.store.edit((d) => {
      const at = { wall: window.board.wall, type: 'note', w: 200, y: 0 }
      const a = d.add('card', { ...at, x: 0, text: '# Hall\n[x] paint' })
      const b = d.add('card', { ...at, x: 300, text: 'A *lamp*' })
      d.add('line', { wall: at.wall, a, b })
    })
    document.querySelector('.side button:last-of-type').focus()
  })
  const heard = () => page.evaluate(() => document.querySelector('.only-read[role=status]:not(.sync *)').textContent)
  /** WebKit says a key was pressed before the page has heard it. */
  const until = async (test) => {
    for (let i = 0; i < 30; i++) {
      if (await test()) return true
      await page.waitForTimeout(100)
    }
    return false
  }
  const focus = () => page.evaluate(() => (document.activeElement === window.board.stage ? 'wall' : document.activeElement.className))
  const hears = (words) => page.waitForFunction((w) => document.querySelector('.only-read[role=status]:not(.sync *)').textContent === w, words).then(() => true, () => false)
  const first = 'Note: Hall. paint (done). Connected to Note: A lamp. 1 of 2'

  await page.evaluate(() => document.querySelector('.stage').focus())
  await page.keyboard.press('Tab')
  check('Tab goes to the first card, and it is said', await hears(first), await heard())
  await page.keyboard.press('Tab')
  check('then to the next', await hears('Note: A lamp. Connected to Note: Hall. paint (done). 2 of 2'), await heard())
  await page.keyboard.press('Tab')
  check('and after the last, off the wall', await until(async () => (await focus()) !== 'wall'), await focus())
  await page.waitForTimeout(100)
  await page.evaluate(() => (window.board.select([]), window.board.stage.focus()))
  await page.keyboard.press('Tab')
  await hears(first)
  await page.keyboard.press('Shift+F10')
  const inBar = () => page.evaluate(() => !!document.activeElement.closest('.bar'))
  check('a key goes to what can be done with a card', await until(inBar), await focus())
  const x = await page.evaluate(() => window.board.chosen[0].x)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  check('the arrows go along it, and the card stays', (await inBar()) && (await page.evaluate(() => window.board.chosen[0].x)) === x)
  await page.keyboard.press('Escape')
  check('Escape goes back to the card', (await until(async () => (await focus()) === 'wall')) && (await hears(first)), [await focus(), await heard()])
  await page.keyboard.press('Enter')
  check('Enter writes in it', await until(async () => (await focus()).includes('field')), await focus())
  await page.keyboard.press('Escape')
  await hears(first)
  await page.keyboard.press('Escape')
  await hears('')
  await page.keyboard.press('Tab')
  check('Escape and Tab leave the wall, however many cards are on it', await until(async () => (await focus()) !== 'wall'), await focus())
  await page.evaluate(() => (window.board.step(false), window.board.stage.focus()))
  await page.keyboard.press('Delete')
  check('after a card is deleted one is still on the wall', (await until(() => page.evaluate(() => window.board.inOrder.length === 1))) && (await focus()) === 'wall', await focus())
  check('and it is said', await until(async () => (await page.locator('[role=status]', { hasText: 'Deleted' }).count()) === 1))
  check('the wall has a heading', (await page.getByRole('heading', { level: 1, name: 'My wall' }).count()) === 1)
  await page.keyboard.press('/')
  await page.keyboard.type('See as a page')
  await page.keyboard.press('Enter')
  check('a wall can be read as a page', await until(() => page.locator('.page').getByText('lamp').isVisible()))
  check('no errors in the page', !errors.length, errors)
} finally {
  await app.end()
}
process.exit(failed ? 1 : 0)
