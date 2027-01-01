// Fingers, trackpads and a phone's keyboard: what each browser tells in its own way.
import { ENGINE, enter, start } from './server.mjs'

let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}
const app = await start()
try {
  const phone = await app.browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, ...(ENGINE !== 'firefox' && { isMobile: true }) })
  phone.setDefaultTimeout(6000)
  await enter(phone, true)
  await phone.getByRole('button', { name: 'See as a wall' }).click()
  await phone.evaluate(() => {
    const { store, board } = window
    store.edit((d) => {
      for (let i = 0; i < 12; i++) d.add('card', { wall: board.wall, type: 'note', text: `Note ${i}`, x: (i % 2) * 200, y: Math.floor(i / 2) * 120, w: 180 })
    })
    board.look({ x: 5, y: 80, z: 1 })
    // Fingers as the browser tells them: where each is, one event at a time.
    window.touch = (type, id, x, y) =>
      board.stage.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }))
    board.stage.setPointerCapture = () => {} // made-up fingers cannot be captured
  })
  const cam = () => phone.evaluate(() => window.board.cam)
  const where = (text) => phone.evaluate((text) => window.store.cardsOf(window.board.wall).find((c) => c.text === text), text)

  // Two fingers go apart: what is between them stays there.
  const before = await cam()
  const after = await phone.evaluate(() => {
    const { touch, board } = window
    const at = (x, y) => ({ x: (x - board.cam.x) / board.cam.z, y: (y - board.cam.y) / board.cam.z })
    const was = at(200, 400)
    touch('pointerdown', 11, 150, 400)
    touch('pointerdown', 12, 250, 400)
    for (let i = 1; i <= 10; i++) touch('pointermove', 11, 150 - i * 5, 400), touch('pointermove', 12, 250 + i * 5, 400)
    touch('pointerup', 11, 100, 400)
    touch('pointermove', 12, 320, 500) // the finger left does not throw the wall about
    touch('pointerup', 12, 320, 500)
    const is = at(200, 400)
    return { z: board.cam.z, off: Math.hypot(is.x - was.x, is.y - was.y) }
  })
  check('two fingers zoom', Math.abs(after.z / before.z - 2) < 0.02 && after.off < 1, after)

  // A finger moves the wall; only a card that was tapped goes with it.
  await phone.evaluate(() => window.board.look({ x: 5, y: 80, z: 1 }))
  await phone.touchscreen.tap(90, 100)
  const chosen = await phone.evaluate(() => window.board.chosen.map((c) => c.text))
  check('a tap selects a card', chosen.join() === 'Note 0', chosen)
  await phone.evaluate(() => {
    window.touch('pointerdown', 21, 90, 100)
    for (let i = 1; i <= 8; i++) window.touch('pointermove', 21, 90 + i * 4, 100)
    window.touch('pointerup', 21, 122, 100)
  })
  check('and then a finger moves it', (await where('Note 0')).x > 10, await where('Note 0'))
  await phone.evaluate(() => {
    window.touch('pointerdown', 22, 90, 460)
    for (let i = 1; i <= 8; i++) window.touch('pointermove', 22, 90, 460 - i * 10)
    window.touch('pointerup', 22, 90, 380)
  })
  check('on any other card it moves the wall', (await cam()).y === 0 && (await where('Note 6')).y === 360, await cam())

  // The keyboard of a phone takes the lower half.
  await phone.evaluate(() => {
    const { board, store } = window
    board.look({ x: 5, y: 80, z: 1 })
    board.edit(store.cardsOf(board.wall).find((c) => c.text === 'Note 10').id)
  })
  await phone.setViewportSize({ width: 390, height: 480 })
  await phone.waitForTimeout(300)
  const field = await phone.locator('.field').boundingBox()
  check('the card one writes in stays above the keyboard', field.y > 0 && field.y + field.height < 480, field)
  await phone.setViewportSize({ width: 390, height: 844 })
  const small = await phone.evaluate(() => CSS.supports('-webkit-touch-callout', 'none') && !document.querySelector('meta[name=viewport]').content.includes('maximum-scale'))
  check('iOS does not zoom into the field', !small)

  // A Mac's trackpad in Safari, with its events.
  const z = await phone.evaluate(() => {
    const { board } = window
    board.finish()
    board.look({ x: 0, y: 0, z: 1 })
    const say = (type, scale) => board.stage.dispatchEvent(Object.assign(new Event(type, { cancelable: true, bubbles: true }), { scale, clientX: 100, clientY: 100 }))
    const quiet = [say('gesturestart', 1), say('gesturechange', 1.2), say('gesturechange', 1.5), say('gestureend', 1.5), say('gesturestart', 1), say('gesturechange', 1.1)]
    return { z: board.cam.z, quiet: quiet.every((went) => !went) }
  })
  check('a pinch on a trackpad zooms the wall and not the page', Math.abs(z.z - 1.65) < 0.01 && z.quiet, z)
} finally {
  await app.end()
}
process.exit(failed ? 1 : 0)
