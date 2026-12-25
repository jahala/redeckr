/** A document that needs more memory than the converter has.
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
  // 400 megapixels, as 33 photos from a phone have.
  const pictures = Array.from({ length: 4 }, (_, index) => blankPng(10_000 + index, 10_000))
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

it.each([1, 2, 3, 4, 5, 6])('DECK3 fits %i', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await addFiles(page, [droppedFile('photos.pptx', await deckWithPictures(Array.from({ length: 3 }, (_, i) => blankPng(10_000 + i, 10_000))))])
  expect(await refusals(page)).toEqual([])
  await page.context().close()
}, 200_000)
it('DECK3 needs more than 1 GB', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin, () => {
    const Memory = WebAssembly.Memory
    WebAssembly.Memory = class extends Memory {
      constructor(limits: WebAssembly.MemoryDescriptor) {
        if (limits.initial > 16_384) throw new RangeError('no')
        super(limits)
      }
    }
  })
  await addFiles(page, [droppedFile('photos.pptx', await deckWithPictures(Array.from({ length: 3 }, (_, i) => blankPng(10_000 + i, 10_000))))])
  expect(await refusals(page)).toHaveLength(1)
}, 200_000)
