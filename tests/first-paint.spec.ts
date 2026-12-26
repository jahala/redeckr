/** What a visitor pays before they have done anything.
 *
 *  The sizes are taken at the server, uncompressed: the bytes that left it are
 *  what "ships" means, and a browser's own count can be changed by its cache or
 *  by a service worker. */
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import {
  addFiles,
  droppedFile,
  isEngineAsset,
  openApp,
  refusals,
  startApp,
  tileCount,
  underServiceWorker,
  type ServedApp,
} from './app-harness'
import { makePdf } from './helpers'

const FIRST_PAINT_BUDGET = 47_000
const FIRST_VISIT_BUDGET = 445_000

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

beforeEach(() => app.forget())

function shipped(): string {
  return `${app.bytes()} bytes:\n${app.served().map((file) => `  ${file.bytes}\t${file.path}`).join('\n')}`
}

it('paints the page for under 47 KB', async () => {
  // Without a service worker the server sees the page load and nothing else.
  const context = await app.browser.newContext({ serviceWorkers: 'block' })
  const page = await openApp(context, app.origin)
  await page.waitForFunction(() => document.fonts.check('800 20px "Schibsted Grotesk"')
    && [...document.fonts].some((face) => face.family.includes('Grotesk')))
  // The font is not part of it: it comes when the page has been painted.
  const late = await page.evaluate(() => {
    const painted = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? Infinity
    return performance.getEntriesByType('resource')
      .filter((entry) => entry.startTime > painted)
      .map((entry) => new URL(entry.name).pathname)
  })
  expect(late).toEqual([expect.stringMatching(/\.woff2$/)])
  const first = app.served().filter((file) => !late.includes(file.path))
  expect(first.length).toBeGreaterThan(0)
  expect(first.reduce((sum, file) => sum + file.bytes, 0), shipped()).toBeLessThan(FIRST_PAINT_BUDGET)
  await context.close()
})

it('has everything it needs to work offline for under 445 KB', async () => {
  const context = await app.browser.newContext()
  await underServiceWorker(await openApp(context, app.origin))
  expect(app.served().map((file) => file.path)).toContain('/sw.js')
  expect(app.bytes(), shipped()).toBeLessThan(FIRST_VISIT_BUDGET)
  await context.close()
})

it('never asks for the engine when the files are PDFs', async () => {
  const context = await app.browser.newContext()
  const asked: string[] = []
  context.on('request', (request) => asked.push(new URL(request.url()).pathname))
  const page = await openApp(context, app.origin)
  await underServiceWorker(page)
  await addFiles(page, [droppedFile('two-pager.pdf', await makePdf([[400, 600], [400, 600]]))])

  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(2)
  // What was asked for and not only what was served: this server has no engine.
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter((path) => path.startsWith('/engine/'))).toEqual([])
  expect(app.served().filter(isEngineAsset)).toEqual([])
  await context.close()
})
