// The speed test: a wall of 1,000 cards, moved and zoomed on a computer and on a slow phone. It fails when half of the
// frames of a movement take longer than a phone's screen allows for something that moves smoothly.
//   make speed
import { enter, start } from './server.mjs'

const N = 1000
const LIMITS = { computer: 20, phone: 34 }

const app = await start()
let failed = false
try {
  const owner = await app.browser.newPage()
  await enter(owner, true)
  await owner.evaluate(async (n) => {
    const { store, board } = window
    const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 800 })
    const g = canvas.getContext('2d')
    const { pictures } = board
    const made = []
    for (let i = 0; i < 24; i++) {
      for (let k = 0; k < 40; k++) {
        g.fillStyle = `oklch(${0.4 + Math.random() * 0.5} 0.12 ${i * 15 + Math.random() * 40})`
        g.fillRect(Math.random() * 600, Math.random() * 800, 200, 200)
      }
      made.push(await pictures.add(await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg'))))
    }
    store.edit((d) => {
      const ids = []
      for (let i = 0; i < n; i++) {
        const at = { wall: board.wall, x: (i % 36) * 300, y: Math.floor(i / 36) * 380, w: 270, z: i }
        const p = made[i % made.length]
        ids.push(
          d.add('card', i % 5 < 3 ? { ...at, type: 'image', picture: p.picture, colors: p.colors, h: 350 } : { ...at, type: 'note', color: ['', 'yellow', 'blue'][i % 3], text: '# Idea\nA note with enough words in it to fill three or four lines of a card.\n[ ] one\n[x] two' }),
        )
        if (i % 12 === 0 && i) d.add('line', { wall: board.wall, a: ids[i - 1], b: ids[i] })
      }
    })
    await store.settled()
  }, N)
  await owner.waitForFunction(async () => !(await window.store.db.outbox(1)).length, null, { timeout: 60_000, polling: 250 })

  for (const [name, view, slower] of [
    ['computer', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }, 1],
    ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }, 4],
  ]) {
    if (process.env.ONLY && process.env.ONLY !== name) continue
    const context = await app.browser.newContext(view)
    const page = await context.newPage()
    await enter(page)
    await page.waitForFunction((n) => window.store.state.cards.size >= n, N)
    const session = await context.newCDPSession(page)
    if (slower > 1) await session.send('Emulation.setCPUThrottlingRate', { rate: slower })
    if (name === 'phone') await page.getByRole('button', { name: 'See as a wall' }).click()
    if (process.env.TRACE) await app.browser.startTracing(page, { path: `${process.env.TRACE}/${name}.json` })
    const results = await page.evaluate(async () => {
      const { board } = window
      const frame = () => new Promise(requestAnimationFrame)
      const rest = () => new Promise((ok) => setTimeout(ok, 700))
      const t0 = performance.now()
      board.open(board.wall)
      await frame()
      const open = Math.round(performance.now() - t0)
      const run = async (n, step) => {
        await rest()
        const times = []
        let last = await frame()
        for (let i = 0; i < n; i++) {
          step(i)
          const now = await frame()
          times.push(now - last)
          last = now
        }
        times.sort((a, b) => a - b)
        return [times[Math.floor(n / 2)], times[Math.floor(n * 0.95)]].map(Math.round)
      }
      const wheel = (dx, dy, zoom) => board.stage.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: dy, ctrlKey: !!zoom, clientX: 190, clientY: 400, bubbles: true, cancelable: true }))
      const out = { open }
      out.moveFar = await run(60, (i) => wheel(i % 40 < 20 ? 6 : -6, i % 30 < 15 ? 4 : -4))
      out.zoomAll = await run(90, (i) => wheel(0, i < 45 ? -9 : 9, true))
      await board.fitTo({ x: 5400, y: 5000, w: 400, h: 400 }, 1)
      out.moveNear = await run(60, (i) => wheel(i % 60 < 30 ? 24 : -24, i % 30 < 15 ? 14 : -14))
      out.elements = board.drawn.elements
      return out
    })
    if (process.env.TRACE) await app.browser.stopTracing()
    for (const key of ['moveFar', 'zoomAll', 'moveNear']) if (results[key][0] > LIMITS[name]) failed = true
    console.log(name.padEnd(9), JSON.stringify(results))
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/speed-${name}.png` })
    await context.close()
  }
} finally {
  await app.end()
}
if (failed) {
  console.error('Too slow: half of the frames of a movement take longer than', LIMITS)
  process.exit(1)
}
