/** The engine arrives with the first office file, and not again.
 *
 *  tests/first-paint.spec.ts holds the other half: until an office file is
 *  dropped, nothing asks for the engine at all. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import {
  addFiles,
  corpusFile,
  isEngineAsset,
  openApp,
  refusals,
  startApp,
  tileCount,
  type ServedApp,
} from './app-harness'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

it('fetches the engine for the first office file and reuses it for the next', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin)
  expect(app.served().filter(isEngineAsset)).toEqual([])

  await addFiles(page, [await corpusFile('deck.pptx')])
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page), 'three slides').toBe(3)
  expect(app.served().map((file) => file.path)).toContain('/engine/lowa/soffice.wasm.1')

  app.forget()
  await addFiles(page, [await corpusFile('budget.xlsx')])
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page), 'and one sheet').toBe(4)
  expect(app.served().filter(isEngineAsset)).toEqual([])
  await context.close()
}, 300_000)

it('converts in the same tab once a missing engine has been put in place', async () => {
  const bare = await startApp({ engine: false })
  try {
    const page = await openApp(await bare.browser.newContext(), bare.origin)
    await addFiles(page, [await corpusFile('memo.docx')])
    expect(await tileCount(page), 'no engine, so no pages').toBe(0)

    bare.addEngine()
    await addFiles(page, [await corpusFile('memo.docx')])
    expect(await tileCount(page)).toBe(2)
  } finally {
    await bare.stop()
  }
}, 300_000)
