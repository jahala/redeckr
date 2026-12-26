/** The connection drops while the converter is being downloaded.
 *
 *  It is 83 MB in nine files, so this happens to real people on
 *  a train. The person must be told, and the same tab must be able to try again. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import {
  addFiles,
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
import { docx } from './word-files'

const FILES = [
  '/engine/zeta/zetaHelper.js',
  '/engine/lowa/soffice.js',
  '/engine/lowa/soffice.data.js.metadata',
  '/engine/lowa/soffice.data.1',
  '/engine/lowa/soffice.wasm.1',
  '/engine/lowa/soffice.wasm.3',
  '/engine/office-thread.js',
  '/engine/fonts/NotoSansThai-Regular.ttf',
]

let app: ServedApp
/** The address whose answer breaks off half way. */
let cut: string | null = null
let broken = 0

beforeAll(async () => {
  app = await startApp({ engine: true })
  app.server.prependListener('request', (request: IncomingMessage, response: ServerResponse) => {
    if (request.url !== cut) return
    response.end = ((body: Uint8Array) => {
      response.write(body.subarray(0, body.length / 2), () => {
        broken += 1
        request.socket.destroy()
      })
      return response
    }) as typeof response.end
  })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

/** A tab with one page on the board, so that there is something to lose. */
async function tab(serviceWorkers: 'allow' | 'block'): Promise<Page> {
  const page = await openApp(await app.browser.newContext({ serviceWorkers }), app.origin)
  if (serviceWorkers === 'allow') await underServiceWorker(page)
  await addFiles(page, [droppedFile('kept.pdf', await makePdf([[300, 400]]))])
  return page
}

it.each([['with', 'allow'], ['without', 'block']] as const)('gives a message for every file that can break (%s a service worker)', async (_, serviceWorkers) => {
  for (const file of FILES) {
    // A tab of its own, because what arrived whole is kept and not asked for again.
    const page = await tab(serviceWorkers)
    const reasons: string[] = []
    page.on('console', (message) => { if (message.type() === 'warning') reasons.push(message.text()) })
    cut = file
    broken = 0
    await addFiles(page, [droppedFile('thai.docx', docx(['ภาษาไทย']))])
    cut = null
    expect(reasons.join('\n'), `the console says why, for ${file}`).toMatch(/^The converter stopped: \S/m)
    expect(broken, `${file} was asked for`).toBeGreaterThan(0)
    expect(await refusals(page), file).toEqual([expect.stringMatching(/^thai\.docx could not be converted.*could not be downloaded.*add the file again/)])
    expect(await tileCount(page), 'what was on the board stays').toBe(1)
    expect(await page.locator('.engine-frame').count(), 'nothing of the failed start is left').toBe(0)
    await page.context().close()
  }
}, 200_000)

it('can try again in the same tab', async () => {
  const page = await tab('allow')
  cut = '/engine/lowa/soffice.wasm.2'
  await addFiles(page, [await corpusFile('memo.docx')])
  cut = null
  expect(await tileCount(page)).toBe(1)
  await addFiles(page, [await corpusFile('memo.docx')])
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(3)
  await page.context().close()
}, 200_000)

it('works in a browser that will not keep files this large', async () => {
  const page = await tab('allow')
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Storage.overrideQuotaForOrigin', { origin: app.origin, quotaSize: 60_000_000 })
  await addFiles(page, [await corpusFile('memo.docx')])
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(3)
  await page.context().close()
}, 200_000)

it('shows how far the download has come, and only the first time', async () => {
  const page = await tab('allow')
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    const watch = (id: string): void => {
      const element = document.getElementById(id)
      if (element === null) throw new Error(id)
      new MutationObserver(() => seen.push(element.textContent)).observe(element, { childList: true, characterData: true, subtree: true })
    }
    watch('busy-count')
    watch('live')
  })
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0))

  await addFiles(page, [await corpusFile('memo.docx')])
  const first = await seen()
  const shares = first.flatMap((text) => /^(\d+) of \d\d MB$/.exec(text)?.[1] ?? []).map(Number)
  expect(shares.length).toBeGreaterThan(5)
  expect(shares).toEqual([...shares].sort((a, b) => a - b))
  expect(first.filter((text) => text === 'Getting the Office converter ready. This happens once.'), 'said out loud, once').toHaveLength(1)

  const again = await openApp(page.context(), app.origin)
  const labels: string[] = []
  again.on('console', (message) => labels.push(message.text()))
  await again.evaluate(() => {
    const text = document.getElementById('busy-text')
    if (text === null) throw new Error('no busy text')
    new MutationObserver(() => console.info(`label ${text.textContent}`)).observe(text, { childList: true })
  })
  await addFiles(again, [await corpusFile('memo.docx')])
  expect(labels.filter((label) => label.startsWith('label Converting')).length).toBeGreaterThan(0)
  expect(labels.filter((label) => label.startsWith('label Getting'))).toEqual([])
  await page.context().close()
}, 200_000)
