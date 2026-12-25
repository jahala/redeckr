/** The lazy-load contract, second half: what was fetched once is kept.
 *
 *  A quarter of a gigabyte of engine is a bargain paid once and a scandal paid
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
  corpusFile,
  isEngineAsset,
  openApp,
  refusals,
  startApp,
  tileCount,
  underServiceWorker,
  visitApp,
  type ServedApp,
} from './app-harness'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 300_000)

afterAll(async () => {
  await app?.stop()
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
