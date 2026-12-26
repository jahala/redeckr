/** A document that needs more memory than the converter has, and a converter that
 *  gets stuck while it starts, or holds up the page.
 *
 *  LibreOffice gets a fixed amount and stops for good when it runs out. The
 *  person must be told in words, and the next document must still convert. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, openApp, refusals, startApp, tileCount, type ServedApp } from './app-harness'
import { blankPng, deckWithPictures } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

it('says so in words, and converts the next file', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  // Small on disk and enormous once unpacked, as a photo is.
  const picture = blankPng(14_000, 14_000)
  const deck = await deckWithPictures([picture, picture, picture, picture, picture, picture])
  await addFiles(page, [droppedFile('photos.pptx', deck), await corpusFile('memo.docx')])

  expect(await refusals(page)).toEqual([
    'photos.pptx could not be converted, because it needs more than the converter can handle in a browser.'
      + ' Open it in the program it was made with, save it as a PDF, and add that.',
  ])
  expect(await tileCount(page), 'the memo after it').toBe(2)
}, 200_000)

it('converts a deck of photos that needs more than 1 GB', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  // 360 megapixels, as 30 photos from a phone have. Measured on Linux and in
  // Chromium: that never fits in 1 GB and always in 1.5 GB. At 400 it depends on
  // how the threads meet whether 2 GB is enough.
  const pictures = Array.from({ length: 5 }, (_, index) => blankPng(8_500 + index, 8_500))
  await addFiles(page, [droppedFile('photos.pptx', await deckWithPictures(pictures))])
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(3)
}, 200_000)

it('makes do with 1 GB on a device that will not give more', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin, () => {
    const Memory = WebAssembly.Memory
    WebAssembly.Memory = class extends Memory {
      constructor(limits: WebAssembly.MemoryDescriptor) {
        if (limits.initial > 16_384) {
          console.info('refused 2 GB')
          throw new RangeError('could not allocate memory')
        }
        super(limits)
      }
    }
  })
  const refused = page.waitForEvent('console', (message) => message.text() === 'refused 2 GB')
  await addFiles(page, [await corpusFile('memo.docx')])
  await refused
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(2)
}, 200_000)

it('says that the device is too small when it will not give even that', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin, () => {
    WebAssembly.Memory = class {
      constructor() {
        throw new RangeError('could not allocate memory')
      }
    } as unknown as typeof WebAssembly.Memory
  })
  await addFiles(page, [await corpusFile('memo.docx')])
  expect(await refusals(page)).toEqual([
    'memo.docx could not be converted, because this device has too little free memory for the office converter.'
      + ' Close other tabs and programs, or save the file as a PDF in the program it was made with, and add that.',
  ])
}, 200_000)

it('says what to do with a file that is not what its name says', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await addFiles(page, [droppedFile('broken.pptx', Buffer.from('PK\x03\x04 and nothing after it'))])
  expect(await refusals(page)).toEqual([
    'broken.pptx could not be converted, because the converter could not read it.'
      + ' Open it in the program it was made with, save it as a PDF, and add that.',
  ])
}, 200_000)

/** Cut the line between the page and the first LibreOffices while they start.
 *  About one start in a thousand stops there by itself, and never says that it did. */
async function openWithStuckStarts(stuck: number) {
  const context = await app.browser.newContext()
  await context.clock.install()
  await context.addInitScript((count) => {
    const main = window.top as Window & { stuck?: number }
    if (window === main) return
    window.Worker = class extends Worker {
      override postMessage(message: { cmd?: string }, transfer?: StructuredSerializeOptions | Transferable[]): void {
        if (message.cmd === 'LOWA-channel' && (main.stuck ?? 0) < count) {
          main.stuck = (main.stuck ?? 0) + 1
          console.info('stuck')
          return
        }
        super.postMessage(message, transfer as Transferable[])
      }
    }
  }, stuck)
  return openApp(context, app.origin)
}

it('starts LibreOffice again when it got stuck', async () => {
  const page = await openWithStuckStarts(1)
  const stuck = page.waitForEvent('console', (message) => message.text() === 'stuck')
  const added = addFiles(page, [await corpusFile('memo.docx')])
  await stuck
  await page.clock.fastForward(30_000)
  await added
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(2)
  expect(await page.locator('.engine-frame').count(), 'the stuck one is gone').toBe(1)
}, 200_000)

it('says what to do when LibreOffice gets stuck every time', async () => {
  const page = await openWithStuckStarts(3)
  const added = addFiles(page, [await corpusFile('memo.docx')])
  for (const patience of [30_000, 60_000, 120_000]) {
    await page.waitForEvent('console', (message) => message.text() === 'stuck')
    await page.clock.fastForward(patience)
  }
  await added
  expect(await refusals(page)).toEqual([
    'memo.docx could not be converted, because it needs more than the converter can handle in a browser.'
      + ' Open it in the program it was made with, save it as a PDF, and add that.',
  ])
}, 200_000)

it('does not tell LibreOffice that its window has another size', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin, () => {
    if (self === top) return
    const add = window.addEventListener.bind(window)
    window.addEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      // The listeners of LibreOffice itself, by the name of its list of them.
      if (type !== 'resize' || typeof listener !== 'function' || !listener.toString().includes('JSEvents')) return add(type, listener, options)
      console.info('LibreOffice listens')
      add(type, () => console.info('LibreOffice hears it'), options)
    }
  })
  const said: string[] = []
  page.on('console', (message) => { if (message.text().startsWith('LibreOffice')) said.push(message.text()) })
  await addFiles(page, [await corpusFile('memo.docx')])
  expect(await refusals(page)).toEqual([])
  expect(said).toEqual(['LibreOffice listens'])
}, 200_000)
