/** The lazy-load contract, second half: what was fetched once is kept.
 *
 *  83 MB of engine are a bargain paid once and a scandal paid
 *  twice, so this is the promise that makes the whole design defensible. The
 *  test states it the only way that cannot be faked: after the first visit the
 *  origin is taken off the air entirely — the browser is put offline *and* the
 *  server is shut down, open sockets included — and then the app is asked to
 *  convert a document it has never seen before.
 *
 *  Everything that answers after that point is answering out of the service
 *  worker's cache, which is exactly the claim. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Response } from 'playwright'
import {
  addFiles,
  buildApp,
  corpusFile,
  droppedFile,
  isEngineAsset,
  openApp,
  refusals,
  startApp,
  tileCount,
  underServiceWorker,
  visitApp,
  type ServedApp,
} from './app-harness'
import { docx } from './word-files'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 300_000)

afterAll(async () => {
  await app?.stop()
})

/** What the page gets from the service worker is not asked for here. */
const askedFor = (part: string): string[] => app.served().map(({ path }) => path).filter((path) => path.startsWith(part))

it('fetches a font for the file that needs it, once, and only that one', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await underServiceWorker(page)
  app.forget()
  await addFiles(page, [await corpusFile('memo.docx')])
  expect(askedFor('/engine/fonts/'), 'an English file').toEqual([])

  const thai = droppedFile('thai.docx', docx(['ภาษาไทย']))
  await addFiles(page, [thai, await corpusFile('memo.docx'), thai])
  expect(await refusals(page)).toEqual([])
  expect(askedFor('/engine/fonts/')).toEqual(['/engine/fonts/NotoSansThai-Regular.ttf'])
  await page.context().close()
})

it('does not fetch LibreOffice again when only our own part of the converter is new', async () => {
  const context = await app.browser.newContext()
  const first = await openApp(context, app.origin)
  await underServiceWorker(first)
  await addFiles(first, [await corpusFile('memo.docx')])

  const built = await buildApp()
  const worker = Buffer.from(built.get('/sw.js') ?? []).toString()
  const next = worker.replace(/(engine:["'`])\w+/, '$1next')
  expect(next).not.toBe(worker)
  app.deploy(new Map([...built, ['/sw.js', Buffer.from(next)]]))
  await first.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update() })
  await first.close()

  const second = await openApp(context, app.origin)
  // The new worker takes over and clears away what it replaces.
  await second.waitForFunction(async () => !(await caches.keys()).some((name) => name.startsWith('redeckr-engine-')))
  app.forget()
  await addFiles(second, [await corpusFile('memo.docx')])
  expect(await refusals(second)).toEqual([])
  expect(askedFor('/engine/office-thread.js'), 'ours').toHaveLength(1)
  expect(askedFor('/engine/lowa/'), 'the 83 MB').toEqual([])
  app.deploy(built)
  await context.close()
})

it('converts on a second visit with the network gone — the engine is cached', async () => {
  const context = await app.browser.newContext()

  // ── First visit ──────────────────────────────────────────────────────────
  // The service worker has to be in control before the engine is fetched, or
  // it never sees those responses and has nothing to cache.
  const first = await openApp(context, app.origin)
  await underServiceWorker(first)
  app.forget()
  await addFiles(first, [await corpusFile('memo.docx')])
  expect(await refusals(first)).toEqual([])
  expect(await tileCount(first)).toBe(2)

  const engineBytes = app.served().filter(isEngineAsset).reduce((total, file) => total + file.bytes, 0)
  expect(engineBytes, 'the first visit should have downloaded the engine').toBeGreaterThan(1024 * 1024)
  await first.close()

  // ── The network goes away ────────────────────────────────────────────────
  await context.setOffline(true)
  await app.goDark()
  app.forget()

  // ── Second visit ─────────────────────────────────────────────────────────
  const second = await context.newPage()
  const fromNetwork: string[] = []
  second.on('response', (response: Response) => {
    if (response.url().startsWith(app.origin) && !response.fromServiceWorker()) {
      fromNetwork.push(response.url())
    }
  })

  await visitApp(second, app.origin)

  // A document the app has never converted before: a cached *result* would
  // prove nothing, a cached engine converting fresh input proves everything.
  await addFiles(second, [await corpusFile('pitch.pptx')])

  expect(await refusals(second)).toEqual([])
  expect(await tileCount(second)).toBe(2)
  expect(app.served(), 'the origin was down — nothing could have been fetched').toEqual([])
  expect(fromNetwork, 'every response should have come from the service worker').toEqual([])
}, 600_000)
