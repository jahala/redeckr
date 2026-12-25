/** A returning visitor gets the new version, and the old one is not kept.
 *
 *  The caches in the browser are the only thing this app stores that can grow.
 *  Each is named after what is in it (vite.config.ts), and a new version removes
 *  the ones it replaces. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import {
  addFiles,
  buildApp,
  droppedFile,
  openApp,
  startApp,
  tileCount,
  underServiceWorker,
  type ServedApp,
} from './app-harness'
import { makePdf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
})

afterAll(async () => {
  await app?.stop()
})

/** Every file in every cache, by the name of the cache. */
async function kept(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(async () => Object.fromEntries(await Promise.all((await caches.keys()).map(
    async (name) => [
      name,
      (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname).sort(),
    ] as const,
  ))))
}

it('replaces the app, keeps what did not change, and still works offline', async () => {
  const context = await app.browser.newContext()
  const first = await openApp(context, app.origin)
  await underServiceWorker(first)
  await addFiles(first, [droppedFile('one.pdf', await makePdf([[300, 400]]))])
  await first.waitForFunction(() => document.querySelector('.thumb-box canvas') !== null)
  const before = await kept(first)
  expect(Object.keys(before)).toHaveLength(2)

  app.deploy(await buildApp([{
    name: 'the-next-version',
    transform: (code, id) => (id.endsWith('src/ui/main.ts') ? `${code}\ndocument.title = 'next'\n` : undefined),
  }]))
  // The new worker waits for as long as a tab still runs the old version.
  const nextWorker = context.waitForEvent('serviceworker')
  await first.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    const installed = new Promise<void>((resolve) => {
      registration?.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') resolve() })
      })
    })
    await registration?.update()
    await installed
  })
  expect(Object.keys(await kept(first)), 'the old version is still in use').toHaveLength(3)
  await first.close()
  // It says it is activated once it has cleaned up.
  await (await nextWorker).evaluate(async () => {
    const { serviceWorker } = globalThis as unknown as { serviceWorker: ServiceWorker }
    await new Promise<void>((resolve) => {
      const check = (): void => { if (serviceWorker.state === 'activated') resolve() }
      serviceWorker.addEventListener('statechange', check)
      check()
    })
  })

  const second = await openApp(context, app.origin)
  const after = await kept(second)
  const onDemand = Object.keys(before).find((name) => name.startsWith('redeckr-lazy-')) ?? ''
  expect(before[onDemand]?.length, 'the previewer was kept').toBeGreaterThan(0)
  expect(Object.keys(after), 'the old version is gone').toHaveLength(2)
  expect(after[onDemand], 'the previewer did not change, so it is not fetched again').toEqual(before[onDemand])

  await app.goDark()
  await second.reload()
  expect(await second.title()).toBe('next')
  await addFiles(second, [droppedFile('two.pdf', await makePdf([[300, 400], [310, 410]]))])
  expect(await tileCount(second)).toBe(2)
  await context.close()
})
