// Heavy pictures: made light on the device, kept as they were only where the owner says so.
//   make app
import { crc32, deflateSync } from 'node:zlib'
import { createHash, randomFillSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { enter, hear, HOME, start } from './server.mjs'

const shots = process.env.SHOTS
const MB = 1 << 20
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}

/** A picture as a camera makes it, as a PNG: soft shapes under a fine grain, which packs badly. `clear`: see-through. */
function photo(w, h, clear = false) {
  const deep = clear ? 4 : 3
  const rows = randomFillSync(Buffer.alloc((w * deep + 1) * h))
  for (let y = 0; y < h; y++) {
    const at = y * (w * deep + 1)
    rows[at] = 0
    for (let x = 0; x < w; x++)
      for (let k = 0; k < deep; k++) {
        const i = at + 1 + x * deep + k
        rows[i] = k === 3 ? (x < w / 2 ? 0 : 255) : 100 + 80 * Math.sin(x / 400 + k) * Math.cos(y / 300) + (rows[i] & 31)
      }
  }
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
  head.set([8, clear ? 6 : 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(rows, { level: 1 })), part('IEND', Buffer.alloc(0))])
}

const app = await start()
/** Written down: Playwright takes no more than 50 MB from memory. */
const png = (name, buffer) => {
  const path = join(app.data, `${name}.png`)
  writeFileSync(path, buffer)
  return path
}
const errors = []
try {
  const context = await app.browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB', acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  hear(page, errors)
  const shot = async (p, name) => shots && (await p.waitForTimeout(500), await p.screenshot({ path: `${shots}/${name}.png` }))
  const add = async (...files) => {
    const before = (await on()).length
    await page.locator('input[type=file]').first().setInputFiles(files)
    await page.waitForFunction((n) => window.store.cardsOf(window.board.wall).length === n, before + files.length)
  }
  const on = () => page.evaluate(() => window.store.cardsOf(window.board.wall))
  // Asked from here: Playwright takes the promise of a function that is waited for as a yes.
  const sent = async () => {
    for (let left = 200; left; left--) {
      if (await page.evaluate(async () => !(await window.store.db.outbox(1)).length && !(await window.store.db.pictures()).length)) return
      await page.waitForTimeout(100)
    }
    throw new Error('not everything was sent')
  }
  /** What the server has of a picture. */
  const kept = (hash, small = '') =>
    page.evaluate(async (at) => {
      const r = await fetch(at)
      if (!r.ok) throw new Error(`${at} ${r.status}`)
      const blob = await r.blob()
      const map = await createImageBitmap(blob)
      const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')
      g.drawImage(map, 0, 0, 1, 1, 0, 0, 1, 1)
      return { bytes: blob.size, w: map.width, h: map.height, alpha: g.getImageData(0, 0, 1, 1).data[3] }
    }, `/api/v1/pictures/${hash}${small}`)
  await enter(page, true)

  const camera = photo(6000, 4000)
  check('a photo of a camera is heavy', camera.length > 40 * MB, camera.length / MB)
  await add(png('camera', camera))
  await sent()
  const [one] = await on()
  const light = await kept(one.picture)
  console.log(`       ${(camera.length / MB).toFixed(0)} MB became ${(light.bytes / MB).toFixed(1)} MB`)
  check('it is made light on its way in', light.bytes < 5 * MB && light.w === 2560 && light.h === 1707, light)
  check('the wall shows a small one', (await kept(one.picture, '?small')).w === 640)
  check('its shape is right, and its original is not kept', one.w === 320 && one.h === 213 && !one.original, one)

  const plain = photo(300, 200)
  await add(png('plain', plain), png('clear', photo(3000, 2000, true)))
  await sent()
  const all = await on()
  check('a light picture stays as it is, to the byte', (await kept(all.find((c) => c.text === 'plain').picture)).bytes === plain.length)
  check('what is see-through stays so', (await kept(all.find((c) => c.text === 'clear').picture)).alpha === 0)

  await page.locator('input[type=file]').first().setInputFiles({ name: 'moving.gif', mimeType: 'image/gif', buffer: Buffer.concat([Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), Buffer.alloc(10 * MB)]) })
  await page.getByText('moving.gif is more than 10 MB').waitFor()
  check('a heavy picture that moves is refused, with the reason', true)

  await page.goto(`${HOME}/settings/room`)
  await page.getByText(/ of 10 GB used/).waitFor()
  await shot(page, 'room')
  const taken = () => page.waitForResponse((r) => r.url().endsWith('/api/v1/room') && r.request().method() === 'PUT')
  let done = taken()
  await page.getByText('The original too').click()
  await done
  done = taken()
  await page.getByLabel('Largest file').selectOption('10 MB')
  await done
  await page.locator('.side').getByText('My wall').click()
  await page.locator('.settings').waitFor({ state: 'detached' })
  const before = (await on()).length
  const studio = photo(3000, 1000)
  await add(png('studio', studio), png('camera', camera))
  await sent()
  const now = await on()
  const two = now.find((c) => c.text === 'studio')
  check('the original is kept beside it when the owner says so', two.original && two.size === `${studio.length} png`, two)
  check('but not one over the largest file', now.length === before + 2 && now.filter((c) => c.original).length === 1)
  await page.evaluate((id) => window.board.onPicture(window.store.state.cards.get(id)), two.id)
  await shot(page, 'room-look')
  const coming = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download the original \(PNG, / }).click()
  const hash = createHash('sha256').update(readFileSync(await (await coming).path())).digest('hex')
  check('and downloaded as it was', hash === two.original, hash)
  await page.keyboard.press('Escape')

  // Less than the settings allow, so that the server itself says no: what a route answers does not reach WebKit behind a
  // service worker.
  const db = new DatabaseSync(join(app.data, 'wall.db'))
  db.prepare("UPDATE settings SET value = ? WHERE name = 'room'").run(Buffer.from(JSON.stringify({ file: 10 * MB, space: 1 })))
  db.close()
  await add(png('late', photo(1000, 700)))
  await page.getByText('The server has no space left for pictures and files').first().waitFor()
  check('without room on the server a picture waits on the device', (await page.evaluate(async () => (await window.store.db.pictures()).length)) === 1)
  check('and its card does not', !(await page.evaluate(async () => (await window.store.db.outbox(1)).length)))
  await page.goto(`${HOME}/settings/room`)
  await page.getByLabel('Space limit').selectOption('25 GB')
  await sent()
  check('and goes once there is some', true)

  // Space back, from what was deleted a while ago
  await page.locator('.side').getByText('My wall').click()
  await page.locator('.settings').waitFor({ state: 'detached' })
  const gone = (await on()).find((c) => c.original)
  await page.evaluate((id) => window.store.edit((d) => d.card(id, { gone: true })), gone.id)
  await sent()
  const old = new DatabaseSync(join(app.data, 'wall.db'))
  old.exec('UPDATE pictures SET added_at = added_at - 8 * 86400')
  old.close()
  await page.goto(`${HOME}/settings/room`)
  await page.getByRole('button', { name: 'Free up space…' }).click()
  await page.getByRole('dialog').getByText('studio').first().waitFor()
  check('what only deleted cards show is listed: the picture and its original', (await page.getByRole('dialog').locator('li').count()) === 2)
  await shot(page, 'room-clear')
  await page.getByRole('button', { name: 'Cancel' }).click()
  // Asks the server: a browser keeps what it was given, and Firefox answers from that.
  const there = (hash) => page.evaluate(async (at) => (await fetch(at, { cache: 'no-store' })).status, `/api/v1/files/${hash}?save`)
  check('nothing goes before the owner says so', (await there(gone.original)) === 200)
  await page.getByRole('button', { name: 'Free up space…' }).click()
  await page.getByRole('button', { name: 'Delete for good' }).click()
  await page.getByText(/MB freed/).waitFor()
  check('then it goes, and what a wall shows stays', (await there(gone.original)) === 404 && (await there(one.picture)) === 200)
  check('and there is nothing more to free', !(await page.getByRole('button', { name: 'Free up space…' }).count()))

  const phone = await (await app.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark', locale: 'it-IT' })).newPage()
  await phone.context().addCookies(await context.cookies())
  await phone.goto(`${HOME}/settings/room`)
  await phone.getByText(/ usati su 25 GB/).waitFor()
  check('the settings fit on a phone', await phone.evaluate(() => document.documentElement.scrollWidth <= 390))
  await shot(phone, 'room-phone')
  check('no errors in the page', !errors.length, errors)
} finally {
  await app.end()
}
process.exit(failed ? 1 : 0)
