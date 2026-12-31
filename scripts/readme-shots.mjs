// Takes the pictures of the readme, docs/images, from the demo's walls in the running app, in light and dark.
//   make shots          all of them; ONLY=zoom,phones for some
// Needs Playwright (as `make app`) and ffmpeg with WebP. family-*.webp needs an OpenTodo and a Read with something in
// them: OPENTODO and READ, each "address token".
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { enter, HOME, start, watch } from './e2e/server.mjs'

const OUT = 'docs/images'
const only = process.env.ONLY?.split(',')
const wanted = (name) => !only || only.includes(name)
mkdirSync(OUT, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'shots-'))
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])

const still = (png, name) => {
  writeFileSync(join(work, 'still.png'), png)
  ffmpeg('-i', join(work, 'still.png'), '-c:v', 'libwebp', '-quality', '86', '-compression_level', '6', join(OUT, `${name}.webp`))
}

const data = (png) => `data:image/png;base64,${png.toString('base64')}`

/**
 * Hangs windows and phones of the app on a painting of the demo. Each is [png, x, y, width]; the first one can change.
 * What does not fit in the picture is cut off.
 */
async function hang(browser, scheme, painting, [width, height], things, scale = 1.5) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  const dark = scheme === 'dark'
  await page.setContent(`<style>
    body { margin: 0; background: none }
    main { position: relative; height: ${height}px; overflow: hidden; border-radius: 20px; background: #000 }
    .on { position: absolute; inset: -8px; width: calc(100% + 16px); height: calc(100% + 16px); object-fit: cover; filter: blur(1.5px) saturate(1.15) brightness(${dark ? 0.55 : 1}) }
    .window, .phone { position: absolute; box-shadow: 0 0 0 1px #0003, 0 12px 28px #0005, 0 32px 80px #0007 }
    .window { border-radius: 14px }
    .phone { border-radius: 44px; box-shadow: 0 0 0 9px ${dark ? '#2b3244' : '#10151f'}, 0 0 0 10px #fff3, 0 24px 60px #0009 }
  </style><main><img class="on" src="data:image/jpeg;base64,${readFileSync(`internal/server/sample/${painting}.jpg`, 'base64')}">
  ${things.map(([png, x, y, w]) => `<img class="${w < 500 ? 'phone' : 'window'}" src="${data(png)}" style="left:${x}px;top:${y}px;width:${w}px">`).join('')}</main>`)
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
  return {
    shot: () => page.screenshot({ omitBackground: true }),
    async change(png) {
      await page.evaluate((src) => {
        const [, first] = document.images
        first.src = src
        return first.decode()
      }, data(png))
    },
    close: () => page.close(),
  }
}
const hung = async (name, ...how) => {
  const picture = await hang(...how)
  still(await picture.shot(), name)
  await picture.close()
}

/** Films a page whose clock stands still between frames, so that every frame is there, however slow the computer. */
class Film {
  frames = []
  constructor(page) {
    this.page = page
  }
  async frame(ms) {
    this.frames.push([await this.page.screenshot(), ms])
  }
  /** Films while something moves. */
  async run(ms, each = 33) {
    for (let t = 0; t < ms; t += each) {
      await this.page.clock.runFor(each)
      await this.frame(each)
    }
  }
  async save(name, browser, scheme, painting, size, x, y, more = []) {
    const { width } = this.page.viewportSize()
    const picture = await hang(browser, scheme, painting, size, [[this.frames[0][0], x, y, width], ...more], 1)
    const lines = []
    for (const [i, [png, ms]] of this.frames.entries()) {
      await picture.change(png)
      const file = join(work, `${name}-${i}.png`)
      writeFileSync(file, await picture.shot())
      lines.push(`file '${file}'\nduration ${ms / 1000}`)
    }
    await picture.close()
    // The last picture is named twice, or its time is not kept.
    writeFileSync(join(work, 'list'), `${lines.join('\n')}\nfile '${join(work, `${name}-${this.frames.length - 1}.png`)}'\n`)
    ffmpeg('-f', 'concat', '-safe', '0', '-i', join(work, 'list'), '-fps_mode', 'vfr', '-c:v', 'libwebp_anim', '-loop', '0', '-g', '9',
      '-quality', '78', '-compression_level', '6', join(OUT, `${name}.webp`))
  }
}

const app = await start({ OTW_DEMO: 'true' })
// One demo for light and one for dark: an address gets three at most.
const demos = {}
const visit = async (colorScheme, options, clock = false) => {
  const context = await app.browser.newContext({
    locale: 'en-GB', timezoneId: 'Europe/Rome', colorScheme, storageState: demos[colorScheme], ...options,
  })
  const page = await context.newPage()
  if (clock) await page.clock.install()
  await watch(page)
  await page.goto(HOME)
  if (!demos[colorScheme]) await page.getByRole('button', { name: 'Try the demo' }).click()
  await page.waitForFunction(() => window.board?.wall)
  demos[colorScheme] ??= await context.storageState()
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(800)
  return page
}
const COMPUTER = { viewport: { width: 1000, height: 640 } }
const TALL = { viewport: { width: 960, height: 720 } }
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
const stop = async (page) => page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
const theme = async (scheme) => {
  if (wanted('zoom')) {
    const phone = await visit(scheme, PHONE)
    const inHand = await phone.screenshot()
    await phone.context().close()
    const page = await visit(scheme, TALL, true)
    await page.getByRole('button', { name: 'Walls', exact: true }).click()
    await page.waitForTimeout(500)
    await page.evaluate(() => void window.board.fit(false))
    await page.waitForTimeout(500)
    await stop(page)
    const film = new Film(page)
    await film.frame(1600)
    await page.evaluate(() => void window.board.visit('demo-palco'))
    await film.run(1240)
    await film.frame(1800)
    // Out as fingers do it, until the wall around opens.
    await page.mouse.move(480, 360)
    await page.keyboard.down('Control')
    for (let n = 0; n < 40 && (await page.evaluate(() => window.board.wall)) === 'demo-palco'; n++) {
      await page.mouse.wheel(0, Math.min(7, 1 + n))
      await film.run(33)
    }
    await page.keyboard.up('Control')
    await page.evaluate(() => void window.board.fit())
    await film.run(660)
    await film.save(`zoom-${scheme}`, app.browser, scheme, 'lily', [1160, 820], 40, 50, [[inHand, 886, 270, 240]])
    await page.context().close()
  }
  if (wanted('history')) {
    const page = await visit(scheme, TALL, true)
    await page.getByRole('button', { name: 'Walls', exact: true }).click()
    await page.getByRole('button', { name: 'History' }).click()
    await page.getByRole('slider').waitFor()
    await page.waitForTimeout(800)
    const film = new Film(page)
    const last = Number(await page.getByRole('slider').getAttribute('max'))
    await film.frame(1400)
    for (let n = 1; n <= last; n++) {
      await page.getByRole('slider').fill(String(n))
      await page.waitForTimeout(120)
      await film.frame(n === last ? 2600 : 650)
    }
    await film.save(`history-${scheme}`, app.browser, scheme, 'golfo', [1080, 820], 60, 50)
    await page.context().close()
  }
  if (wanted('colour')) {
    const page = await visit(scheme, { ...COMPUTER, deviceScaleFactor: 1.5 })
    await page.getByRole('button', { name: 'Walls', exact: true }).click()
    await page.evaluate(() => void window.board.fit(false))
    await page.keyboard.press('/')
    await page.getByRole('searchbox').fill('blue')
    await page.waitForTimeout(900)
    await hung(`colour-${scheme}`, app.browser, scheme, 'wave', [1120, 740], [[await page.screenshot(), 60, 50, 1000]])
    await page.context().close()
  }
  if (wanted('phones')) {
    const page = await visit(scheme, PHONE)
    const shots = [await page.screenshot()]
    await page.evaluate(() => {
      const list = [...document.querySelectorAll('.page h2')]
      list.find((h) => h.textContent === 'Poster').scrollIntoView()
      document.querySelector('.page').scrollBy(0, -70)
    })
    await page.waitForTimeout(700)
    shots.push(await page.screenshot())
    await page.getByRole('button', { name: /as a wall/i }).click()
    await page.waitForTimeout(400)
    await page.evaluate(() => void window.board.fitTo({ x: 0, y: 0, w: 680, h: 862 }))
    await page.waitForTimeout(1500)
    shots.push(await page.screenshot())
    await hung(`phones-${scheme}`, app.browser, scheme, 'cliff', [1120, 700],
      shots.map((png, i) => [png, 70 + i * 345, i === 1 ? 50 : 100, 290]))
    await page.context().close()
  }
  // Last, as it adds a wall.
  if (wanted('tidy')) {
    const page = await visit(scheme, COMPUTER, true)
    await page.getByRole('button', { name: 'Walls', exact: true }).click()
    await page.evaluate(() => {
      const { store, board } = window
      let seed = 11
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      const all = [...store.state.cards.values()].filter((c) => c.type === 'image' && !c.gone)
      let id = ''
      store.edit((d) => {
        id = d.add('wall', { title: 'Everything we like' })
        all.forEach((c, i) => {
          const w = 200
          d.add('card', { wall: id, type: 'image', picture: c.picture, colors: c.colors, text: c.text, w, h: Math.round((c.h * w) / c.w),
            x: Math.round((i % 6) * 165 + random() * 110), y: Math.round(Math.floor(i / 6) * 150 + random() * 100), z: i + 1 })
        })
      })
      board.open(id)
    })
    await page.waitForTimeout(1200)
    await stop(page)
    const film = new Film(page)
    await page.evaluate(() => document.activeElement.blur())
    await film.frame(1500)
    await page.keyboard.press('c')
    await film.run(1240)
    await film.frame(2600)
    await film.save(`tidy-${scheme}`, app.browser, scheme, 'seta', [1120, 740], 60, 50)
    await page.context().close()
  }
}
try {
  for (const scheme of ['light', 'dark']) await theme(scheme)
} finally {
  await app.end()
}

/** Puts the demo's walls in the owner's account, as the demo makes no links. */
async function sample(page) {
  const folder = 'internal/server/sample'
  for (const name of readdirSync(folder).filter((n) => n.endsWith('.jpg'))) {
    const file = readFileSync(join(folder, name))
    const hash = createHash('sha256').update(file).digest('hex')
    await page.evaluate(async ([hash, data]) => {
      const file = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })
      const { ok } = await fetch(`/api/v1/pictures/${hash}`, { method: 'PUT', body: file })
      if (!ok) throw new Error('a picture was refused')
    }, [hash, file.toString('base64')])
  }
  const steps = JSON.parse(readFileSync(join(folder, 'sample.json'), 'utf8'))
  const changes = steps.flatMap(({ day, things }, i) =>
    things.flatMap(({ kind, id, set }) =>
      Object.entries({ ...set, gone: false }).map(([field, value]) => ({
        id: randomUUID().replaceAll('-', ''), kind, entity: id, field, value, step: `demo-${i}`,
        at: `${String(Date.now() + day * 86_400_000 + i).padStart(13, '0')}-0000-demo`,
      }))))
  await page.evaluate(async (changes) => {
    const r = await fetch('/api/v1/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes }) })
    if (!r.ok) throw new Error(await r.text())
  }, changes)
  await page.waitForFunction(() => window.store.isOpen('demo-marea') && window.store.cardsOf('demo-marea').length > 30)
  await page.evaluate(() => {
    const first = window.board.wall
    window.board.open('demo-marea')
    window.store.edit((d) => d.wall(first, { gone: true }))
  })
  await page.waitForTimeout(1500)
}

// Three people on one wall: the owner, and two who came with a link.
if (wanted('together')) {
  const own = await start()
  try {
    const open = async (options) => {
      const page = await (await own.browser.newContext({ ...COMPUTER, deviceScaleFactor: 1.5, locale: 'en-GB', ...options })).newPage()
      page.setDefaultTimeout(8000)
      await watch(page)
      return page
    }
    const owner = await open()
    await enter(owner, true)
    await sample(owner)
    await owner.getByRole('button', { name: 'Walls', exact: true }).click()
    await owner.getByRole('button', { name: 'Share', exact: true }).click()
    await owner.getByLabel('Whoever has the link').selectOption('edit')
    await owner.getByRole('button', { name: 'Make a link' }).click()
    const link = await owner.locator('.share > div input').first().inputValue()
    await owner.getByRole('button', { name: 'Share', exact: true }).click()
    const guests = []
    for (const name of ['Grace', 'Linus']) {
      const page = await open()
      await page.goto(link)
      await page.getByLabel('Your name').fill(name)
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => window.board?.wall)
      guests.push(page)
    }
    const says = async (page, card, words) => {
      await page.evaluate((id) => window.board.select([id]), card)
      if (!(await page.locator('.comments').count())) await page.getByRole('button', { name: 'Comments' }).click()
      await page.getByLabel('Say something').first().fill(words)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(600)
    }
    await says(guests[0], 'demo-pal', 'Can the rust be a little warmer?')
    await says(owner, 'demo-pal', 'Yes. I will try it on newsprint first.')
    await says(guests[1], 'demo-gui', 'Him, but with his back to the sea.')
    for (const g of guests) await g.locator('.comments').getByRole('button', { name: 'Close' }).click()
    for (const scheme of ['light', 'dark']) {
      await owner.emulateMedia({ colorScheme: scheme })
      await owner.evaluate(() => window.board.select(['demo-pal']))
      await owner.waitForTimeout(300)
      await owner.evaluate(() => {
        document.activeElement.blur()
        void window.board.fitTo({ x: 480, y: 0, w: 1580, h: 862 })
      })
      // Where each points, on the wall
      for (const [i, [x, y]] of [[1060, 330], [1500, 720]].entries()) {
        const at = await guests[i].evaluate(([x, y]) => {
          const { cam } = window.board
          const box = document.querySelector('.stage').getBoundingClientRect()
          return [box.left + cam.x + x * cam.z, box.top + cam.y + y * cam.z]
        }, [x, y])
        await guests[i].mouse.move(at[0] - 5, at[1])
        await guests[i].waitForTimeout(200)
        await guests[i].mouse.move(...at)
      }
      await owner.waitForTimeout(900)
      await hung(`together-${scheme}`, own.browser, scheme, 'spiaggia', [1120, 740], [[await owner.screenshot(), 60, 50, 1000]])
    }
  } finally {
    await own.end()
  }
}

// A wall of its owner's, as nothing can be connected to the demo.
if (process.env.OPENTODO && process.env.READ && wanted('family')) {
  const own = await start({ OTW_ALLOW_PRIVATE: 'true' })
  try {
    for (const [i, scheme] of ['light', 'dark'].entries()) {
      const page = await (await own.browser.newContext({ ...COMPUTER, deviceScaleFactor: 1.5, locale: 'en-GB', colorScheme: scheme })).newPage()
      page.setDefaultTimeout(8000)
      await enter(page, i === 0)
      if (i === 0) {
        await page.getByRole('button', { name: 'Account' }).click()
        for (const [name, at] of [['OpenTodo', process.env.OPENTODO], ['Read', process.env.READ]]) {
          const [address, token] = at.split(' ')
          const row = page.locator('.apps > li', { hasText: name })
          await row.getByRole('button', { name: 'Connect' }).click()
          await row.getByLabel('Address').fill(address)
          await row.getByLabel('Token').fill(token)
          await page.keyboard.press('Enter')
          await row.getByRole('button', { name: 'Disconnect' }).waitFor()
        }
        await page.getByRole('button', { name: 'Close' }).click()
        const picture = (name) => ({ name: `${name}.jpg`, mimeType: 'image/jpeg', buffer: readFileSync(`internal/server/sample/${name}.jpg`) })
        await page.locator('input[type=file]').setInputFiles(['seta', 'lily', 'croquet'].map((n) => picture(n)))
        await page.waitForFunction(() => window.store.cardsOf(window.board.wall).length === 3)
        await page.evaluate(() => {
          const { store, board } = window
          const [seta, lily, croquet] = ['seta', 'lily', 'croquet'].map((n) => store.cardsOf(board.wall).find((c) => c.text === n))
          store.edit((d) => {
            d.wall(board.wall, { title: 'House by the sea' })
            d.card(seta.id, { x: 0, y: 0, w: 300, h: 473 })
            d.card(lily.id, { x: 320, y: 0, w: 420, h: 403 })
            d.card(croquet.id, { x: 320, y: 423, w: 420, h: 256 })
            d.add('card', { wall: board.wall, type: 'note', x: 760, y: 0, w: 300, z: 9, text: '# Living room\nGreen and brass, little else. Curtains down to the floor.' })
          })
        })
        await page.getByRole('button', { name: 'Tasks and articles' }).click()
        const put = async (words, x, y) => {
          await page.locator('.shelf').getByText(words).first().click()
          await page.evaluate(([x, y]) => {
            const [c] = window.board.chosen
            window.store.edit((d) => d.card(c.id, { x, y, w: 300 }))
          }, [x, y])
        }
        await put('Fabric samples', 760, 130)
        await put('Call the carpenter', 760, 210)
        await put('Measure the window', 760, 290)
        await page.locator('.stage').getByRole('checkbox', { name: 'Measure the window' }).click()
        await page.getByRole('tab', { name: 'Articles' }).click()
        await put('Low lights', 760, 370)
        await page.locator('.shelf .quote').first().click()
        await page.evaluate(() => {
          const [c] = window.board.chosen
          window.store.edit((d) => d.card(c.id, { x: 760, y: 480, w: 300 }))
        })
        await page.waitForTimeout(1500)
        await page.getByRole('tab', { name: 'Tasks' }).click()
      } else await page.getByRole('button', { name: 'Tasks and articles' }).click()
      await page.getByRole('button', { name: 'Walls', exact: true }).click()
      await page.evaluate(() => {
        document.activeElement.blur()
        window.board.select([])
      })
      await page.waitForTimeout(500)
      await page.evaluate(() => void window.board.fit(false))
      await page.waitForTimeout(700)
      await hung(`family-${scheme}`, own.browser, scheme, 'barca', [1120, 740], [[await page.screenshot(), 60, 50, 1000]])
    }
  } finally {
    await own.end()
  }
}
rmSync(work, { recursive: true, force: true })
