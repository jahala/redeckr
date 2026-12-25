/** Nothing leaves the tab, checked on the wire.
 *
 *  A whole session runs through the app: drop files, arrange them, rotate,
 *  delete, export, come back and drop more. Then everything that left the
 *  browser is read back (tests/wiretap.ts). The claim holds for any file anyone
 *  drops, because nothing about these ones is written into the search.
 *
 *  This is the app as anyone builds it. The public site also counts visits, and
 *  tests/count.spec.ts holds that one message to what it may say.
 *
 *  tests/privacy-office.spec.ts does the same with an office file and the real
 *  conversion engine. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import {
  addFiles,
  droppedFile,
  exportedPdf,
  refusals,
  startApp,
  tileCount,
  underServiceWorker,
  visitApp,
  type DroppedFile,
  type ServedApp,
} from './app-harness'
import { fixtureBytes, makePdf, pageSizesOf, pdfTextByPage } from './helpers'
import { lettersOut, wiretap } from './wiretap'

const NOTHING = { elsewhere: [], uploads: [], carrying: [] }

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

it('never sends a byte of a dropped file anywhere', async () => {
  // A text no other file in the world carries, so finding it is unambiguous.
  const marker = `redeckr-${randomUUID()}`
  const contract = droppedFile('contract.pdf', await makePdf([[360, 480], [360, 480], [360, 480]], marker))
  const documents: DroppedFile[] = [
    contract,
    droppedFile('photo.jpg', fixtureBytes('photo.jpg')),
    droppedFile('logo.png', fixtureBytes('logo.png')),
  ]
  const tap = await wiretap(app)
  const page = await tap.context.newPage()
  await visitApp(page, app.origin)
  await underServiceWorker(page)

  await addFiles(page, documents)
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page), 'three PDF pages and two images').toBe(5)

  // Arrange it: carry the first page to the end with the keyboard, rotate a
  // page, throw one away.
  await page.locator('#page-grid .tile').first().focus()
  await page.keyboard.press(' ')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.locator('#page-grid .tile .rotate').first().click()
  await page.locator('#page-grid .tile .delete').last().click()
  expect(await tileCount(page)).toBe(4)

  const exported = await exportedPdf(page)
  expect(await pageSizesOf(exported)).toHaveLength(4)
  // The marker really was in the app's hands: it comes back out in the export.
  expect((await pdfTextByPage(exported)).join(' ').replace(/\s+/g, '')).toContain(marker)

  // A second visit, where a request to "sync what you did last time" would live.
  await visitApp(page, app.origin)
  await addFiles(page, [contract])
  expect(await refusals(page)).toEqual([])

  expect(tap.received(), 'the recorder must have heard the page load').toBeGreaterThan(0)
  expect(lettersOut(tap, documents, marker)).toEqual(NOTHING)
  await tap.close()
}, 120_000)

it('would notice: the recorder hears every kind of leak it is meant to', async () => {
  const file = droppedFile('photo.jpg', fixtureBytes('photo.jpg'))
  const tap = await wiretap(app)
  const page = await tap.context.newPage()
  await visitApp(page, app.origin)

  await page.evaluate(async (bytes) => {
    const piece = new Uint8Array(bytes)
    const base64 = btoa(String.fromCharCode(...piece))
    const quietly = (sending: Promise<unknown>): Promise<unknown> => sending.catch(() => {})
    await quietly(fetch('/upload', { method: 'POST', body: piece }))
    // One character in front moves the base64 off its three-byte boundary.
    await quietly(fetch(`/pixel?x${encodeURIComponent(base64)}`))
    await quietly(fetch('/header', { headers: { 'x-note': base64 } }))
    await quietly(fetch('http://elsewhere.test/page', { mode: 'no-cors' }))
    await quietly(fetch('https://elsewhere.test/secure', { mode: 'no-cors' }))
    const settled = (socket: WebSocket): Promise<unknown> =>
      new Promise((resolve) => { socket.onclose = resolve })
    await settled(new WebSocket(`ws://${location.host}/socket`))
    await settled(new WebSocket('ws://elsewhere.test/socket'))
    const code = 'fetch("http://elsewhere.test/worker", { mode: "no-cors" }).catch(() => {}).then(() => postMessage(0))'
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
    await new Promise((resolve) => { worker.onmessage = resolve })
  }, [...file.buffer.subarray(100, 400)])

  const heard = lettersOut(tap, [file], 'no such text')
  expect(heard.uploads).toEqual(['POST /upload', 'UPGRADE /socket'])
  expect(heard.carrying?.map((line) => line.replace(/\?.*(?= carries)/, ''))).toEqual([
    'POST /upload carries photo.jpg',
    'GET /pixel carries photo.jpg',
    'GET /header carries photo.jpg',
  ])
  expect(heard.elsewhere).toEqual([
    'GET http://elsewhere.test/page',
    'CONNECT elsewhere.test:443',
    'CONNECT elsewhere.test:80',
    'GET http://elsewhere.test/worker',
  ])
  await tap.close()
}, 120_000)
