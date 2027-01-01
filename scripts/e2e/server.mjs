// Starts the built app with an empty data folder, and a browser with its owner signed in.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
/** The browser to use: chromium, or the engine of Firefox (firefox) or of Safari (webkit). */
export const ENGINE = process.env.ENGINE ?? 'chromium'
const engine = require(process.env.PLAYWRIGHT ?? 'playwright')[ENGINE]

export const PORT = Number(process.env.PORT ?? 8399)
export const HOME = `http://localhost:${PORT}`
export const OWNER = { code: 'TEST-TEST-TEST', name: 'Ada', email: 'ada@example.com', password: 'correct horse battery' }

export async function start(more = {}) {
  const data = mkdtempSync(join(tmpdir(), 'wall-'))
  const run = () =>
    spawn(process.env.WALL ?? './opentodowall', [], {
      env: { ...process.env, OTW_DATA_DIR: data, OTW_ADDR: `127.0.0.1:${PORT}`, OTW_SETUP_CODE: OWNER.code, ...more },
      stdio: ['ignore', 'ignore', process.env.VERBOSE ? 'inherit' : 'ignore'],
    })
  const ready = async () => {
    for (let i = 0; i < 100; i++) {
      if (await fetch(`${HOME}/healthz`).then((r) => r.ok, () => false)) return
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw new Error('the server did not start')
  }
  let server = run()
  await ready()
  const browser = await engine.launch(ENGINE === 'chromium' ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {})
  return {
    browser,
    /** The server goes away, as a network does. */
    stop: () => new Promise((ok) => (server.once('exit', ok), server.kill())),
    again: () => ((server = run()), ready()),
    /** The server takes connections and says nothing, as one at home does when asked from elsewhere. */
    silent: (on) => server.kill(on ? 'SIGSTOP' : 'SIGCONT'),
    data,
    async end() {
      await browser.close()
      server.kill()
      rmSync(data, { recursive: true, force: true })
    },
  }
}

/** Lets a page show the test what is on its wall (web/src/Shell.tsx). */
export const watch = (page) => page.addInitScript(() => (window.wallTest = true))

/** Collects the errors of a page. WebKit says this of a request that the page gave up because it was left, which is none. */
export const hear = (page, errors, where = '') =>
  page.on('pageerror', (e) => e.message.endsWith('due to access control checks.') || errors.push(where + e.message))

/** Opens a page again. Playwright's WebKit crashes at times when a page with a service worker is reloaded, so this is a new
 * visit; and now and then it fails to load one for reasons of its own, so it may try three times. */
export async function revisit(page) {
  const at = page.url()
  for (let left = ENGINE === 'webkit' ? 2 : 0; ; left--)
    try {
      await page.goto('about:blank')
      await page.goto(at)
      return await page.waitForFunction(() => document.querySelector('#root *'), null, { timeout: 4000 })
    } catch (e) {
      if (!left) throw e
    }
}

/** Makes the account the first time, signs in after that, and waits for a wall. */
export async function enter(page, first = false, welcome = false) {
  await watch(page)
  await page.goto(HOME)
  if (first) {
    await page.getByLabel('Code').fill(OWNER.code)
    await page.getByLabel('Your name').fill(OWNER.name)
  }
  await page.getByLabel('Email address').fill(OWNER.email)
  await page.getByLabel('Password').fill(OWNER.password)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.board?.wall)
  if (!first || welcome) return
  // The server keeps that it was closed: leaving the page before it knows brings the welcome back.
  const kept = page.waitForResponse('**/api/v1/welcomed')
  await page.getByRole('button', { name: 'Open my wall' }).click()
  await kept
}
