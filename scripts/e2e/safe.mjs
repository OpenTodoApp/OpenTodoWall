// What a person wrote is never lost: the page goes, the server is silent, it goes back to a backup, two write at once.
import { copyFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { enter, start } from './server.mjs'

let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}
const app = await start()
try {
  const context = await app.browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  await enter(page, true)
  const texts = (p) => p.evaluate(() => window.store.cardsOf(window.board.wall).map((c) => c.text))
  const sent = (p) => p.waitForFunction(async () => !(await window.store.db.outbox(1)).length, null, { polling: 100 })
  const has = (p, text) => p.waitForFunction((text) => window.store?.cardsOf(window.board.wall).some((c) => c.text === text), text)
  const wall = page.url()

  // The page goes while one writes
  await page.evaluate(() => window.board.write('note'))
  await page.keyboard.type('Half a sent')
  await page.evaluate(() => {
    window.store.edit((d) => d.add('card', { wall: window.board.wall, type: 'note', text: 'in the same moment', x: 600, w: 200 }))
    location.href = 'about:blank'
  })
  await page.waitForURL('about:blank')
  await page.goto(wall)
  await page.waitForFunction(() => window.board?.wall)
  const left = await texts(page)
  check('leaving the page keeps what was being written', left.includes('Half a sent') && left.includes('in the same moment'), left)
  await page.evaluate(() => window.board.edit(window.store.cardsOf(window.board.wall).find((c) => c.text === 'Half a sent').id))
  await page.keyboard.type('ence')
  await page.evaluate(() => window.store.leave()) // another app is opened on a phone, and the page lives on
  check('going away for a moment keeps it', (await texts(page)).includes('Half a sentence'))
  await page.keyboard.type(', whole')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  check('and one goes on writing in the same step', (await texts(page)).includes('Half a sent'), await texts(page))
  await page.keyboard.press('Control+Shift+z')
  await sent(page)

  // Two people in one note
  const other = await (await app.browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
  other.setDefaultTimeout(8000)
  await enter(other)
  await page.evaluate(() => window.store.edit((d) => d.add('card', { wall: window.board.wall, type: 'note', text: 'List\n- one\n- two', y: 300, w: 200 })))
  await has(other, 'List\n- one\n- two')
  const open = (p) => p.evaluate(() => window.board.edit(window.store.cardsOf(window.board.wall).find((c) => c.text.startsWith('List')).id))
  await open(page)
  await open(other)
  await page.keyboard.type(' and mine')
  await other.keyboard.press('Control+Home')
  await other.keyboard.type('Our ')
  await other.keyboard.press('Escape')
  await has(page, 'Our List\n- one\n- two')
  await page.keyboard.press('Escape')
  check('what two people write in one note at once is all there', (await texts(page)).includes('Our List\n- one\n- two and mine'), await texts(page))
  await has(other, 'Our List\n- one\n- two and mine')
  await page.evaluate(() => window.board.edit(window.store.cardsOf(window.board.wall).find((c) => c.text.startsWith('Our')).id))
  await other.evaluate(() => window.store.edit((d) => d.card(window.store.cardsOf(window.board.wall).find((c) => c.text.startsWith('Our')).id, { text: 'Theirs' })))
  await has(page, 'Theirs')
  await page.keyboard.press('Escape')
  check('looking into a note does not undo what someone else wrote', (await texts(page)).includes('Theirs'), await texts(page))
  await sent(page)

  // The server takes connections and says nothing
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.goto('about:blank')
  await page.goto(wall) // the page is the service worker's from here on
  await page.waitForFunction(() => window.board?.wall)
  await page.waitForTimeout(500)
  await page.goto('about:blank')
  app.silent(true)
  const from = Date.now()
  await page.goto(wall)
  await page.waitForFunction(() => window.board?.wall && window.store.cardsOf(window.board.wall).length)
  const took = Date.now() - from
  check('the app opens beside a silent server', took < 5000, took)
  await page.evaluate(() => window.store.edit((d) => d.add('card', { wall: window.board.wall, type: 'note', text: 'in the silence', y: 600, w: 200 })))
  app.silent(false)
  await has(other, 'in the silence')
  check('and what was done arrives when it speaks again', true)

  // The server goes back to a backup
  await sent(page)
  execFileSync(process.env.WALL ?? './opentodowall', ['backup'], { env: { ...process.env, OTW_DATA_DIR: app.data } })
  await page.evaluate(() => window.store.edit((d) => d.add('card', { wall: window.board.wall, type: 'note', text: 'after the backup', y: 700, w: 200 })))
  await has(other, 'after the backup')
  await sent(page)
  await page.goto('about:blank')
  await other.goto('about:blank') // or it gives back what was lost before anyone looks
  await app.stop()
  for (const end of ['-wal', '-shm']) rmSync(`${app.data}/wall.db${end}`, { force: true })
  const day = new Date().toISOString().slice(0, 10)
  copyFileSync(`${app.data}/backups/wall-${day}.db`, `${app.data}/wall.db`)
  await app.again()
  const third = await (await app.browser.newContext()).newPage()
  await enter(third)
  await third.waitForFunction(() => window.store.cardsOf(window.board.wall).length > 3)
  const then = await texts(third)
  await third.evaluate(() => window.store.edit((d) => d.add('card', { wall: window.board.wall, type: 'note', text: 'new since', y: 800, w: 200 })))
  await page.goto(wall)
  await has(page, 'new since')
  await has(third, 'after the backup')
  check('devices give a server that went back to a backup what it lost', !then.includes('after the backup'), then)
  check('and get what is new on it', true)
} catch (e) {
  failed++
  console.error(e)
} finally {
  app.silent(false)
  await app.end()
}
process.exit(failed ? 1 : 0)
