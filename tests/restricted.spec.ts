/** PDFs that are encrypted and still open without a password.
 *
 *  Banks and public offices send these: anyone may read them, and a setting
 *  asks programs not to change them. Merging one is what a person means to do
 *  with it. The program that opens them (qpdf) is fetched when the first one
 *  arrives. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import {
  addFiles,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  startApp,
  tileCount,
  type ServedApp,
} from './app-harness'
import { fixtureBytes, makePdf, pdfTextByPage } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

const qpdf = (): string[] => app.served().map((file) => file.path).filter((path) => path.includes('qpdf'))

it('go into the pack like any other PDF', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await addFiles(page, [droppedFile('plain.pdf', await makePdf([[300, 400]]))])
  expect(qpdf(), 'a plain PDF needs no qpdf').toEqual([])

  await addFiles(page, ['restricted.pdf', 'restricted-web.pdf'].map((name) => droppedFile(name, fixtureBytes(name))))
  expect(await refusals(page)).toEqual([])
  expect(qpdf().length).toBeGreaterThan(0)
  await page.waitForFunction(() => document.querySelector('.thumb-box.pending') === null)
  expect(await page.locator('.thumb-box canvas').count(), 'every page has its preview').toBe(25)

  const text = await pdfTextByPage(await exportedPdf(page))
  expect(text.slice(1).map((line) => line.trim())).toEqual(
    [1, 2].flatMap(() => Array.from({ length: 12 }, (_, index) => `statement ${index + 1}`)),
  )
})

it('are told apart from the ones that do need a password', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await addFiles(page, ['encrypted.pdf', 'encrypted-web.pdf'].map((name) => droppedFile(name, fixtureBytes(name))))
  const reasons = await refusals(page)
  expect(reasons).toHaveLength(2)
  for (const reason of reasons) expect(reason).toMatch(/password/)
  expect(await tileCount(page)).toBe(0)
})

it('ask for a connection when qpdf cannot be fetched', async () => {
  const context = await app.browser.newContext({ serviceWorkers: 'block' })
  const page = await openApp(context, app.origin)
  await addFiles(page, [droppedFile('plain.pdf', await makePdf([[300, 400]]))])
  await context.setOffline(true)
  await addFiles(page, [droppedFile('restricted.pdf', fixtureBytes('restricted.pdf'))])
  expect(await refusals(page)).toEqual([expect.stringMatching(/check your connection/i)])
  await context.setOffline(false)
  await addFiles(page, [droppedFile('restricted.pdf', fixtureBytes('restricted.pdf'))])
  expect(await tileCount(page), 'and it works once there is one').toBe(13)
})
