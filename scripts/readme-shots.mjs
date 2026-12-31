// Takes the pictures of the readme, docs/images, from the demo's walls in the running app, in light and dark.
//   make shots          all of them; ONLY=zoom,phones for some
// Needs Playwright (as `make app`) and ffmpeg with WebP. family-*.webp needs an OpenTodo and a Read with something in
// them: OPENTODO and READ, each "address token".
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

/** Films a page whose clock stands still between frames, so that every frame is there, however slow the computer. */
class Film {
  frames = []
  constructor(page) {
    this.page = page
  }
  async frame(ms) {
    const file = join(work, `${this.frames.length}.png`)
    writeFileSync(file, await this.page.screenshot())
    this.frames.push([file, ms])
  }
  /** Films while something moves. */
  async run(ms, each = 33) {
    for (let t = 0; t < ms; t += each) {
      await this.page.clock.runFor(each)
      await this.frame(each)
    }
  }
  save(name, quality = 80) {
    const list = this.frames.map(([file, ms]) => `file '${file}'\nduration ${ms / 1000}`).join('\n')
    // The last picture is named twice, or its time is not kept.
    writeFileSync(join(work, 'list'), `${list}\nfile '${this.frames.at(-1)[0]}'\n`)
    ffmpeg('-f', 'concat', '-safe', '0', '-i', join(work, 'list'), '-fps_mode', 'vfr', '-c:v', 'libwebp_anim', '-loop', '0', '-g', '9',
      '-quality', String(quality), '-compression_level', '6', join(OUT, `${name}.webp`))
  }
}

const app = await start({ OTW_DEMO: 'true' })
const visit = async (colorScheme, options, clock = false) => {
  const context = await app.browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Rome', colorScheme, ...options })
  const page = await context.newPage()
  if (clock) await page.clock.install()
  await watch(page)
  await page.goto(HOME)
  await page.getByRole('button', { name: 'Try the demo' }).click()
  await page.waitForFunction(() => window.board?.wall)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(800)
  return page
}
const COMPUTER = { viewport: { width: 1280, height: 800 } }
const stop = async (page) => page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
const theme = async (scheme) => {
  if (wanted('zoom')) {
    const page = await visit(scheme, COMPUTER, true)
    await page.getByRole('button', { name: 'Walls', exact: true }).click()
    await page.evaluate(() => void window.board.fit(false))
    await page.waitForTimeout(500)
    await stop(page)
    const film = new Film(page)
    await film.frame(1600)
    await page.evaluate(() => void window.board.visit('demo-palco'))
    await film.run(1240)
    await film.frame(1800)
    // Out as fingers do it, until the wall around opens.
    await page.mouse.move(640, 400)
    await page.keyboard.down('Control')
    for (let n = 0; n < 40 && (await page.evaluate(() => window.board.wall)) === 'demo-palco'; n++) {
      await page.mouse.wheel(0, Math.min(7, 1 + n))
      await film.run(33)
    }
    await page.keyboard.up('Control')
    await page.evaluate(() => void window.board.fit())
    await film.run(660)
    film.save(`zoom-${scheme}`)
    await page.context().close()
  }
  if (wanted('history')) {
    const page = await visit(scheme, COMPUTER, true)
    await page.getByRole('button', { name: 'Walls', exact: true }).click()
    await page.getByRole('button', { name: 'History' }).click()
    await page.getByRole('slider').waitFor()
    await page.waitForTimeout(800)
    const film = new Film(page)
    const last = Number(await page.getByRole('slider').getAttribute('max'))
    for (let n = 1; n <= last; n++) {
      await page.getByRole('slider').fill(String(n))
      await page.waitForTimeout(120)
      await film.frame(n === last ? 2600 : 650)
    }
    film.save(`history-${scheme}`)
    await page.context().close()
  }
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
    film.save(`tidy-${scheme}`)
    await page.context().close()
  }
  if (wanted('colour')) {
    const page = await visit(scheme, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 })
    await page.getByRole('button', { name: 'Walls', exact: true }).click()
    await page.evaluate(() => void window.board.fit(false))
    await page.keyboard.press('/')
    await page.getByRole('searchbox').fill('blue')
    await page.waitForTimeout(900)
    still(await page.screenshot(), `colour-${scheme}`)
    await page.context().close()
  }
  if (wanted('phones')) {
    const page = await visit(scheme, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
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
    await page.evaluate(() => void window.board.visit('demo-palco'))
    await page.waitForTimeout(1500)
    shots.push(await page.screenshot())
    const frame = await page.context().newPage()
    await frame.setViewportSize({ width: 1290, height: 900 })
    const line = scheme === 'dark' ? '#39415a' : '#cfd4de'
    await frame.setContent(`<style>body{margin:0;display:flex;gap:36px;padding:16px;justify-content:center}
      img{width:390px;border-radius:44px;box-shadow:0 0 0 8px ${line}}</style>
      ${shots.map((s) => `<img src="data:image/png;base64,${s.toString('base64')}">`).join('')}`)
    await frame.waitForTimeout(300)
    still(await frame.screenshot({ omitBackground: true }), `phones-${scheme}`)
    await page.context().close()
  }
}
try {
  for (const scheme of ['light', 'dark']) await theme(scheme)
} finally {
  await app.end()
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
      still(await page.screenshot(), `family-${scheme}`)
    }
  } finally {
    await own.end()
  }
}
rmSync(work, { recursive: true, force: true })
