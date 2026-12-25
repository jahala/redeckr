/** The app on GitHub Pages.
 *
 *  Pages serves a project from a folder, cannot send the two headers that the
 *  converter needs, and puts all projects of one account on one address. The
 *  service worker adds the headers. It only answers for a page that was opened
 *  after it, so the first visit is loaded twice, and nobody may lose work by it. */
import type { Page } from 'playwright'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, exportedPdf, openApp, refusals, startApp, tileCount, type ServedApp } from './app-harness'
import { makePdf, pageSizesOf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false, pages: true })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

const isolated = (page: Page) => page.waitForFunction(() => crossOriginIsolated && document.readyState === 'complete')

it('becomes ready for the converter by itself, and loads twice for it, not more', async () => {
  const context = await app.browser.newContext()
  let loads = 0
  context.on('page', (page) => page.on('load', () => { loads += 1 }))
  const page = await openApp(context, app.origin)
  await isolated(page)
  await addFiles(page, [droppedFile('two.pdf', await makePdf([[301, 400], [302, 400]]))])
  expect(await refusals(page)).toEqual([])
  expect((await pageSizesOf(await exportedPdf(page))).map(([width]) => width)).toEqual([301, 302])
  expect(loads).toBe(2)
})

it('never reloads a page that somebody is using, and says why an office file must wait', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin, () => {
    // Hold the worker back until the person has begun.
    const register = navigator.serviceWorker.register.bind(navigator.serviceWorker)
    navigator.serviceWorker.register = async (...given) => {
      await new Promise((resolve) => { window.addEventListener('go', resolve, { once: true }) })
      return register(...given)
    }
  })
  await addFiles(page, [droppedFile('one.pdf', await makePdf([[300, 400]]))])
  await page.evaluate(async () => {
    dispatchEvent(new Event('go'))
    await navigator.serviceWorker.ready
  })
  await addFiles(page, [await corpusFile('memo.docx')])
  expect(await tileCount(page), 'the page that was there').toBe(1)
  expect((await refusals(page))[0]).toMatch(/has to be loaded once more.*Export.*reload the page/)
})

it('does not go round in circles where the headers never come', async () => {
  const context = await app.browser.newContext()
  const page = await context.newPage()
  let loads = 0
  page.on('load', () => { loads += 1 })
  // A forced refresh passes the worker by. So does this.
  const session = await context.newCDPSession(page)
  await session.send('Network.enable')
  await session.send('Network.setBypassServiceWorker', { bypass: true })
  await page.goto(`${app.origin}/`)
  await page.waitForFunction(() => sessionStorage.length > 0)
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => document.readyState === 'complete'))
  await addFiles(page, [droppedFile('one.pdf', await makePdf([[300, 400]]))])
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false)
  expect(loads).toBe(2)
})

it('leaves alone what other projects keep on the same address', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin, () => {
    // Only on the first load, or the second would hide what the worker did.
    if (sessionStorage.length > 0) return
    void caches.open('other-project-v1')
    void caches.open('redeckr-app-of-long-ago')
  })
  await isolated(page)
  const kept = await page.evaluate(() => caches.keys())
  expect(kept).toContain('other-project-v1')
  expect(kept, 'its own old ones do go').not.toContain('redeckr-app-of-long-ago')
})

it('works with the network off from the second load on', async () => {
  const own = await startApp({ engine: false, pages: true })
  try {
    const page = await openApp(await own.browser.newContext(), own.origin)
    await isolated(page)
    await own.goDark()
    await page.reload()
    await addFiles(page, [droppedFile('one.pdf', await makePdf([[300, 400]]))])
    expect(await tileCount(page)).toBe(1)
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  } finally {
    await own.stop()
  }
})
