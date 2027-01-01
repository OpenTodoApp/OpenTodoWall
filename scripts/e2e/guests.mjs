// A wall shared with people without an account: looking, commenting, editing, seeing one another, and presenting.
//   make app
import { enter, HOME, start, watch, hear } from './server.mjs'

const shots = process.env.SHOTS
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : 'FAIL '} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`)
}
const app = await start()
const errors = []
const open = async (options = {}) => {
  const context = await app.browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB', ...options })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  hear(page, errors)
  await watch(page)
  return page
}
const shot = async (page, name) => {
  if (!shots) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${shots}/${name}.png` })
}
const texts = (page) => page.evaluate(() => window.store.cardsOf(window.board.wall).map((c) => c.text))
const has = (page, text) => page.waitForFunction((x) => window.store.cardsOf(window.board.wall).some((c) => c.text === x), text)
const lacks = (page, text) => page.waitForFunction((x) => ![...window.store.state.cards.values()].some((c) => c.text === x), text)

try {
  const owner = await open()
  await enter(owner, true)
  const ids = await owner.evaluate(() => {
    const { store, board } = window
    const wall = board.wall
    const made = {}
    store.edit((d) => {
      d.wall(wall, { title: 'Summer festival' })
      const secret = d.add('wall', { title: 'Surprise party', gone: false })
      const inner = d.add('wall', { title: 'Stage', gone: false })
      const card = (fields) => d.add('card', { wall, gone: false, w: 260, ...fields })
      card({ type: 'zone', text: 'Poster', x: 0, y: 0, w: 620, h: 330 })
      made.moon = card({ type: 'note', text: '# The moon\nIt rises behind the stage.', x: 24, y: 70, color: 'yellow' })
      made.type = card({ type: 'note', text: 'One typeface, two sizes', x: 320, y: 70 })
      card({ type: 'zone', text: 'Food', x: 700, y: 0, w: 620, h: 330 })
      card({ type: 'note', text: '[ ] Ice cream\n[x] Water', x: 730, y: 70 })
      card({ type: 'wall', to: inner, x: 0, y: 400, w: 380, h: 250 })
      d.add('card', { wall: inner, type: 'note', text: 'Deep down', x: 0, y: 0, gone: false })
      d.add('card', { wall: secret, type: 'note', text: 'Do not tell Grace', x: 0, y: 0, gone: false })
    })
    void board.fit()
    return { wall, ...made }
  })

  // The links
  const share = async (role, n) => {
    await owner.getByRole('button', { name: 'Share', exact: true }).click()
    await owner.getByLabel('Whoever has the link').selectOption(role)
    if (n) await owner.locator('.share > div').nth(n - 1).waitFor()
    await owner.getByRole('button', { name: 'Make a link' }).click()
    await owner.locator('.share > div').nth(n).waitFor()
    if (role === 'edit') await shot(owner, 'guests-links')
    const address = await owner.locator('.share > div input').nth(n).inputValue()
    await owner.getByRole('button', { name: 'Share', exact: true }).click()
    return address
  }
  await owner.waitForFunction(async () => !(await window.store.db.outbox(1)).length, null, { polling: 100 })
  const [view, comment, edit] = [await share('view', 0), await share('comment', 1), await share('edit', 2)]

  // Looking
  const viewer = await open()
  await viewer.goto(view)
  await viewer.waitForFunction(() => window.board?.wall)
  await has(viewer, 'One typeface, two sizes')
  check('whoever has a link sees the wall, without an account', (await viewer.locator('.name').textContent()) === 'Summer festival')
  check('and not the other walls', !(await viewer.evaluate(() => JSON.stringify([...window.store.state.cards.values(), ...window.store.state.walls.values()]))).match(/Grace|Surprise/))
  check('nothing to write with', !(await viewer.locator('.tools').count()) && !(await viewer.getByRole('button', { name: 'Comments' }).count()))
  await viewer.locator('.stage').dblclick({ position: { x: 640, y: 700 } })
  await viewer.keyboard.press('n')
  check('a double click writes nothing', !(await viewer.locator('.field').count()))

  // Commenting, on a phone
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark', locale: 'it-IT' })
  await phone.goto(comment)
  await shot(phone, 'guests-gate')
  await phone.getByLabel('Il tuo nome').fill('Grace')
  await phone.keyboard.press('Enter')
  await phone.waitForFunction(() => window.board?.wall)
  await shot(phone, 'guests-phone')
  await phone.locator('.talked', { hasText: 'One typeface' }).getByRole('button', { name: 'Commenta' }).click()
  await phone.getByLabel('Scrivi un commento').first().fill('Bellissimo. Più grande?')
  await phone.getByRole('button', { name: 'Invia' }).first().click()
  await shot(phone, 'guests-phone-comments')
  await owner.waitForFunction((id) => window.store.commentsOf(window.board.wall).some((c) => c.card === id && c.guest && c.by === 'Grace'), ids.type)
  check('a comment from the phone reaches the owner', true)
  check('and shows on the card', (await owner.locator(`[data-id="${ids.type}"]`).getAttribute('data-said')) === '1')

  // Editing together
  const editor = await open()
  await editor.goto(edit)
  await editor.getByLabel('Your name').fill('Linus')
  await editor.keyboard.press('Enter')
  await editor.waitForFunction(() => window.board?.wall)
  await owner.getByRole('button', { name: 'Follow Linus' }).waitFor()
  await editor.keyboard.press('n')
  await editor.keyboard.type('Sunflowers')
  await editor.keyboard.press('Escape')
  await has(owner, 'Sunflowers')
  check('what a guest writes appears on the owner’s wall', true)
  await owner.evaluate((id) => window.store.edit((d) => d.card(id, { x: 340 })), ids.type)
  await editor.waitForFunction((id) => window.store.state.cards.get(id).x === 340, ids.type)
  check('and what the owner moves, on the guest’s', true)
  await editor.getByRole('button', { name: 'Colour, symbol and more' }).click()
  const offered = await editor.locator('.wall-menu .rest').count()
  await editor.getByRole('radio', { name: 'Teal' }).click()
  await owner.waitForFunction(() => window.store.state.walls.get(window.board.wall)?.color === 'teal')
  check('a guest who edits gives the wall a colour, and is offered nothing else of it', !offered)
  await editor.keyboard.press('Escape')
  await editor.mouse.move(500, 400)
  await editor.mouse.move(520, 420)
  await owner.locator('.pointing span', { hasText: 'Linus' }).waitFor()
  check('each sees where the other points', true)
  await editor.evaluate(() => window.board.select([]))
  await editor.keyboard.press('Delete')
  await editor.evaluate(() => {
    const { store, board } = window
    const c = store.cardsOf(board.wall).find((o) => o.text === 'Sunflowers')
    board.select([c.id])
  })
  await editor.keyboard.press('Delete')
  await owner.waitForFunction(() => !window.store.cardsOf(window.board.wall).some((c) => c.text === 'Sunflowers'))
  await lacks(editor, 'Sunflowers')
  await editor.getByRole('button', { name: 'Undo' }).first().click()
  await has(owner, 'Sunflowers')
  await has(editor, 'Sunflowers')
  check('a guest’s undo brings the card back, whole', true)
  await owner.evaluate((id) => {
    window.board.select([id])
  }, ids.type)
  await owner.getByRole('button', { name: 'Comments' }).click()
  await owner.getByText('Bellissimo').waitFor()
  await owner.getByLabel('Say something').first().fill('Yes, twice as large.')
  await owner.keyboard.press('Enter')
  await editor.mouse.move(600, 380)
  await shot(owner, 'guests-together')
  await phone.getByText('Yes, twice as large.').waitFor()
  check('the answer reaches the phone', true)
  await owner.locator('.comments').getByRole('button', { name: 'Settle' }).click()
  await owner.waitForFunction((id) => !document.querySelector(`[data-id="${id}"]`)?.dataset.said, ids.type)
  check('a settled comment leaves the card', true)
  await owner.locator('.comments').getByRole('button', { name: 'Close' }).click()

  // Presenting, with a guest who follows
  await owner.evaluate(() => window.board.select([]))
  await owner.keyboard.press('p')
  await owner.getByText('1 / 3').waitFor()
  await editor.getByText('Ada is presenting').click()
  await editor.getByText('Following Ada').waitFor()
  await owner.keyboard.press('ArrowRight')
  await owner.getByText('2 / 3').waitFor()
  const near = async (page) => {
    await page.waitForTimeout(1200)
    return page.evaluate(() => {
      const { x, y, w, h } = window.board.window
      return [Math.round(x + w / 2), Math.round(y + h / 2)]
    })
  }
  const [a, b] = [await near(owner), await near(editor)]
  check('a section fills the screen', Math.abs(a[0] - 310) < 40 && Math.abs(a[1] - 165) < 40, a)
  check('whoever follows sees the same', Math.hypot(a[0] - b[0], a[1] - b[1]) < 30, [a, b])
  await shot(owner, 'guests-present')
  await shot(editor, 'guests-following')
  const count = (await texts(owner)).length
  await owner.keyboard.press('n')
  await owner.keyboard.press('Escape')
  await owner.locator('.tools').waitFor()
  check('no key writes while presenting', (await texts(owner)).length === count)

  // Out of sight, and over
  await owner.evaluate(() => {
    const { store, board } = window
    const door = store.cardsOf(board.wall).find((c) => c.type === 'wall')
    store.edit((d) => d.card(door.id, { gone: true }))
  })
  await lacks(viewer, 'Deep down')
  check('what goes out of the wall goes from the guests’ devices', true)
  await owner.getByRole('button', { name: 'Share', exact: true }).click()
  await owner.locator('.share').getByRole('button', { name: 'End this link' }).first().click()
  await viewer.getByText('This link does not open a wall any more').waitFor()
  check('a link that ends closes the wall at once', true)
  await viewer.goto(view)
  await viewer.getByText('This link does not open a wall any more').waitFor()
  check('and does not open again', true)
  check('no errors in the pages', !errors.length, errors)
} finally {
  await app.end()
}
process.exit(failed ? 1 : 0)
