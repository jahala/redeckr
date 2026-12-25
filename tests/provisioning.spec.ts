/** The first office file, when the engine is not there.
 *
 *  The engine is downloaded by a script and never committed, so this is the
 *  first thing a fresh clone does with a Word file. Whatever is missing, the
 *  person must read what to do in words, and the rest of the app must go on
 *  working. */
import { readFileSync } from 'node:fs'
import { afterEach, expect, it } from 'vitest'
import type { Page } from 'playwright'
import {
  addFiles,
  buildApp,
  corpusFile,
  droppedFile,
  openApp,
  refusals,
  startApp,
  tileCount,
  underServiceWorker,
  type ServedApp,
} from './app-harness'
import { makePdf } from './helpers'

let app: ServedApp

afterEach(async () => {
  await app?.stop()
})

/** Drop a Word file, and take the one refusal it must lead to. */
async function refusalOfMemo(page: Page): Promise<string> {
  await addFiles(page, [await corpusFile('memo.docx')])
  const reasons = await refusals(page)
  expect(reasons).toHaveLength(1)
  expect(reasons[0]).toContain('memo.docx')
  expect(reasons[0], 'an address or a module path is not an explanation').not.toMatch(/https?:|\/engine\/|module/i)
  return reasons[0] ?? ''
}

async function expectStillWorking(page: Page): Promise<void> {
  await addFiles(page, [droppedFile('after.pdf', await makePdf([[300, 400]]))])
  expect(await tileCount(page), 'a PDF still goes in').toBe(1)
}

it('names the command that installs the engine', async () => {
  app = await startApp({ engine: false })
  const page = await openApp(await app.browser.newContext(), app.origin)

  expect(await refusalOfMemo(page)).toContain('node scripts/fetch-engine.mjs')
  await expectStillWorking(page)
})

it('says the same when the download stopped half way', async () => {
  app = await startApp({ engine: false })
  // The wrapper is copied first, so an interrupted install has it and lacks
  // LibreOffice. Starting an engine like that never answers.
  const runtime = (name: string): Buffer =>
    readFileSync(new URL(`../node_modules/zetajs/source/${name}`, import.meta.url))
  app.deploy(new Map([
    ...await buildApp(),
    ['/engine/zeta/zeta.js', runtime('zeta.js')],
    ['/engine/zeta/zetaHelper.js', runtime('zetaHelper.js')],
  ]))
  const page = await openApp(await app.browser.newContext(), app.origin)

  expect(await refusalOfMemo(page)).toContain('node scripts/fetch-engine.mjs')
  await expectStillWorking(page)
})

it('says the same on a host that answers a missing file with a page', async () => {
  app = await startApp({ engine: false })
  const built = await buildApp()
  app.deploy(new Map([...built, ['/engine/engine.json', built.get('/index.html') ?? new Uint8Array()]]))
  const page = await openApp(await app.browser.newContext(), app.origin)
  await underServiceWorker(page)

  expect(await refusalOfMemo(page)).toContain('node scripts/fetch-engine.mjs')
  // Kept in the cache, that page would hide the engine once it is installed.
  expect(await page.evaluate(async () => await caches.match('/engine/engine.json') === undefined)).toBe(true)
})

it('asks for a connection when the network is gone', async () => {
  app = await startApp({ engine: false })
  const page = await openApp(await app.browser.newContext(), app.origin)
  await underServiceWorker(page)
  await app.goDark()

  expect(await refusalOfMemo(page)).toMatch(/check your connection/i)
  await expectStillWorking(page)
})
