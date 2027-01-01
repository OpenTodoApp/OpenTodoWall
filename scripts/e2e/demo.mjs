// Tries the public demo as a visitor does, on a computer and on a phone.
//   make app
import { revisit, HOME, start, watch } from './server.mjs'

const shots = process.env.SHOTS
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}
const app = await start({ OTW_DEMO: 'true' })
const errors = []
try {
  const visit = async (options, name) => {
    const page = await (await app.browser.newContext({ locale: 'en-GB', ...options })).newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => errors.push(e.message))
    await watch(page)
    await page.goto(HOME)
    await page.getByRole('button', { name: 'Try the demo' }).waitFor()
    if (shots) await page.screenshot({ path: `${shots}/demo-gate-${name}.png` })
    await page.getByRole('button', { name: 'Try the demo' }).click()
    await page.waitForFunction(() => window.board?.wall)
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(500)
    if (shots) await page.screenshot({ path: `${shots}/demo-${name}.png` })
    return page
  }
  const a = await visit({ viewport: { width: 1280, height: 800 } }, 'computer')
  check('a visitor finds a wall to try', (await a.locator('.name').textContent()) === 'Festival Marea')
  await a.evaluate(() => window.store.edit((d) => d.add('wall', { title: 'Only mine' })))
  await a.waitForFunction(async () => !(await window.store.db.outbox(1)).length, null, { polling: 100 })
  const b = await visit({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark' }, 'phone')
  check('another visitor does not see theirs', !(await b.evaluate(() => window.store.tops().some((w) => w.title === 'Only mine'))))
  await revisit(a)
  await a.waitForFunction(() => window.board?.wall)
  check('it is still there after opening again', await a.evaluate(() => window.store.tops().some((w) => w.title === 'Only mine')))
  await a.locator('input[type=file]').setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(11 << 20) })
  await a.getByText('more than 10 MB').waitFor()
  check('a picture too heavy for the demo is refused, with the reason', true)
  await app.stop()
  await app.again()
  await revisit(a)
  await a.getByRole('button', { name: /Try the demo|Sign in/ }).first().waitFor()
  check('a new start of the demo asks again', true)
  check('no errors in the page', !errors.length, errors)
} finally {
  await app.end()
}
process.exit(failed ? 1 : 0)
