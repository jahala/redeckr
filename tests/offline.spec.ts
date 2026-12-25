/** Offline is the product's promise, stated the only way it cannot be faked.
 *
 *  The claim is about a first *load*, not a first use: someone opens the page
 *  on the train's wifi, the wifi dies, and the work still happens. So nothing
 *  is dropped while the network is up — the visit is a bare page load, exactly
 *  what a first-time visitor does — and then the origin is taken off the air
 *  entirely: the server is shut down, open sockets included, and the browser
 *  is put offline besides. Whatever the app needs from that point on it must
 *  already hold, or the promise is not kept.
 *
 *  What is asked of it afterwards is the whole job: a reload, three PDF pages
 *  and an image dropped in, a page moved with the keyboard, and an export read
 *  back the way a reader gets it — from the browser's own download. The pack
 *  that lands is inspected page by page, because "the export button did not
 *  throw" is not the claim; "the right PDF came out" is.
 *
 *  The build here carries no conversion engine. Conversion offline is a claim
 *  of its own and tests/cache.spec.ts already holds it against the real
 *  engine; what this spec owns is the path every visitor walks — assemble and
 *  export, with nothing behind the tab. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { BrowserContext, Page, Response } from 'playwright'
import {
  addFiles,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  startApp,
  tileCount,
  underServiceWorker,
  visitApp,
  type ServedApp,
} from './app-harness'
import { fixtureBytes, makePdf, pageSizesOf, pdfTextByPage } from './helpers'

/** Distinct page sizes make every page identifiable after the copy, so the
 *  order that comes out of the export can be read off the pack itself. */
const PAGE_SIZES: ReadonlyArray<readonly [number, number]> = [
  [300, 400],
  [420, 640],
  [200, 260],
]

let app: ServedApp
let context: BrowserContext
let page: Page

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await context?.close()
  await app?.stop()
})

it('assembles and exports with the network gone', async () => {
  context = await app.browser.newContext()
  page = await openApp(context, app.origin)
  // The service worker has to be in control before the network dies: it is the
  // thing that answers afterwards, and until it controls the page it answers
  // nothing. Its own caching finishes before it takes control.
  await underServiceWorker(page)

  // ── The network goes away ──────────────────────────────────────────────
  // Start the accounting here: from now on, a single byte leaving the origin
  // would mean the app was never offline at all.
  app.forget()
  await app.goDark()
  await context.setOffline(true)

  const stillReachable = await page.evaluate(async (origin) => {
    try {
      await fetch(`${origin}/gone-${Date.now()}`, { cache: 'no-store' })
      return true
    } catch {
      return false
    }
  }, app.origin)
  expect(stillReachable, 'the origin must be unreachable, or this proves nothing').toBe(false)

  // From here, anything that answers is answering out of the cache. A response
  // that did not come from the service worker would mean a live network.
  const fromNetwork: string[] = []
  page.on('response', (response: Response) => {
    if (!response.url().startsWith('http')) return
    if (!response.fromServiceWorker()) fromNetwork.push(response.url())
  })

  // A reload is the app being rebuilt from nothing but what was kept.
  await visitApp(page, app.origin)

  const pack = await makePdf(PAGE_SIZES)
  // Settling on the app's own bookkeeping rather than on the page count hoped
  // for: a file the offline app cannot handle then fails as a refusal, with
  // the app's reason attached, instead of as a silent wait.
  await addFiles(page, [
    droppedFile('pack.pdf', pack),
    droppedFile('logo.png', fixtureBytes('logo.png')),
  ])
  expect(await refusals(page), 'nothing should have been refused').toEqual([])
  expect(await tileCount(page)).toBe(PAGE_SIZES.length + 1)

  // A page shown large comes in a part of its own, with styles of its own.
  await page.locator('.larger').last().click()
  await page.waitForSelector('.look-stage img')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.look') as Element).display)).toBe('grid')
  await page.keyboard.press('Escape')

  // Arrange, by keyboard: grab the first page, carry it one place later, drop.
  await page.locator('#page-grid .tile').first().focus()
  await page.keyboard.press(' ')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press(' ')

  const exported = await exportedPdf(page)
  expect(exported.subarray(0, 4)).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]))

  const sizes = await pageSizesOf(exported)
  expect(sizes).toHaveLength(PAGE_SIZES.length + 1)
  // The first two pages have swapped, and only those two.
  expect(sizes.slice(0, 3)).toEqual([
    [...PAGE_SIZES[1]!],
    [...PAGE_SIZES[0]!],
    [...PAGE_SIZES[2]!],
  ])

  const text = await pdfTextByPage(exported)
  expect(text.slice(0, 3).map((line) => line.replace(/\s+/g, ''))).toEqual([
    'page2of3',
    'page1of3',
    'page3of3',
  ])

  expect(fromNetwork, 'everything after the blackout must come from the cache').toEqual([])
  expect(app.served(), 'a dead server cannot serve').toEqual([])
}, 110_000)
