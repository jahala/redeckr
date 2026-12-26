/** Converting on a host like GitHub Pages: from a folder, without the headers
 *  (tests/pages.spec.ts). The service worker supplies them for the page, for the
 *  frame LibreOffice runs in, and for its threads. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, corpusFile, openApp, refusals, startApp, tileCount, type ServedApp } from './app-harness'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true, pages: true })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

it('converts an office file, and another with the network off', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await page.waitForFunction(() => crossOriginIsolated && document.readyState === 'complete')
  await addFiles(page, [await corpusFile('memo.docx')])
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(2)
  await expect.poll(() => page.evaluate(async () => await caches.match(new URL('engine/lowa/soffice.wasm.3', location.href)) !== undefined), { timeout: 60_000 }).toBe(true)
  await app.goDark()
  // The board is not exported, so the page asks before it is left.
  page.on('dialog', (dialog) => { void dialog.accept() })
  await page.reload()
  await addFiles(page, [await corpusFile('budget.xlsx')])
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(1)
}, 200_000)
