/** Counting visits, on the public site and nowhere else.
 *
 *  A visit is one message to the counter. It says which page was opened, which
 *  site led there and when. These tests read it on the wire (tests/wiretap.ts),
 *  so a new field fails here before anyone sends it. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import { addFiles, droppedFile, exportedPdf, refusals, startApp, visitApp, type ServedApp } from './app-harness'
import { makePdf } from './helpers'
import { wiretap } from './wiretap'

const COUNTER = 'http://counter.test'
const SENT = [`POST ${COUNTER}/i/v0/e/`]

let app: ServedApp

beforeAll(async () => {
  // As on GitHub Pages, where the first visit is loaded twice.
  app = await startApp({ engine: false, pages: true, count: 'http://a-token@counter.test' })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

const isolated = (page: Page) => page.waitForFunction(() => crossOriginIsolated && document.readyState === 'complete')

it('sends one message for a whole session, and nothing in it is about a file', async () => {
  const marker = `redeckr-${randomUUID()}`
  const contract = droppedFile('contract.pdf', await makePdf([[360, 480], [360, 480]], marker))
  const tap = await wiretap(app)
  const page = await tap.context.newPage()
  await visitApp(page, app.origin)
  await isolated(page)
  await addFiles(page, [contract])
  expect(await refusals(page)).toEqual([])
  await exportedPdf(page)

  expect(tap.elsewhere()).toEqual(SENT)
  expect(tap.uploads()).toEqual([])
  expect(tap.carrying([contract], marker)).toEqual([])
  const message = JSON.parse(tap.said()[0] ?? '') as { sent_at: string }
  expect(Math.abs(Date.now() - Date.parse(message.sent_at))).toBeLessThan(120_000)
  expect(message).toEqual({
    api_key: 'a-token',
    sent_at: message.sent_at,
    batch: [{
      event: '$pageview',
      timestamp: message.sent_at,
      properties: {
        distinct_id: '$posthog_cookieless',
        $cookieless_mode: true,
        $current_url: `${app.origin}/`,
        $host: new URL(app.origin).host,
        $referrer: '$direct',
      },
    }],
  })
  expect(await tap.context.cookies()).toEqual([])
  await tap.close()
})

it('names the site that led here, and leaves out the rest of both addresses', async () => {
  const tap = await wiretap(app)
  const page = await tap.context.newPage()
  await page.goto(`${app.origin}/?from=a-private-list#section`, { referer: 'https://example.org/search?q=a+secret' })
  await isolated(page)
  expect(tap.elsewhere()).toEqual(SENT)
  const { properties } = (JSON.parse(tap.said()[0] ?? '') as { batch: [{ properties: object }] }).batch[0]
  expect(properties).toMatchObject({ $current_url: `${app.origin}/`, $referrer: 'https://example.org' })
  await tap.close()
})

it.each([
  ['Do Not Track', { doNotTrack: '1' }],
  ['Global Privacy Control', { globalPrivacyControl: true }],
])('sends nothing for a browser that asks with %s', async (_, asks) => {
  const tap = await wiretap(app)
  await tap.context.addInitScript((given) => {
    for (const [name, value] of Object.entries(given)) Object.defineProperty(navigator, name, { value })
  }, asks)
  const page = await tap.context.newPage()
  await visitApp(page, app.origin)
  await isolated(page)
  expect(tap.elsewhere()).toEqual([])
  await tap.close()
})

it('works when the counter cannot be reached, and says that visits are counted', async () => {
  const tap = await wiretap(app)
  const page = await tap.context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await visitApp(page, app.origin)
  await isolated(page)
  await addFiles(page, [droppedFile('one.pdf', await makePdf([[300, 400]]))])
  expect(await refusals(page)).toEqual([])
  expect(errors).toEqual([])
  expect(await page.textContent('#about')).toBe('reDeckr is free and open source. Visits are counted without cookies, in the EU.')
  await tap.close()
})

it('counts, and does not stop the page, where a browser gives sites no storage', async () => {
  const tap = await wiretap(app)
  await tap.context.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', { get: () => { throw new DOMException('blocked', 'SecurityError') } })
  })
  const page = await tap.context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await visitApp(page, app.origin)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
  expect(errors).toEqual([])
  expect(tap.elsewhere()).toEqual(SENT)
  await tap.close()
})

it('is not in a build that has no counter', async () => {
  const plain = await startApp({ engine: false })
  const page = await plain.browser.newPage()
  await visitApp(page, plain.origin)
  expect(await page.locator('footer').textContent()).not.toContain('counted')
  const code = await Promise.all(plain.served().map(async ({ path }) => (await fetch(plain.origin + path)).text()))
  expect(code.join('')).toContain('page-grid')
  expect(code.filter((text) => text.includes('posthog'))).toEqual([])
  await plain.stop()
})
