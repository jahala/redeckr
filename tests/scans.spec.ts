/** Scanned pages have a picture on the board, whatever their scanner wrote.
 *
 *  A scan is one image on a page. Four formats are usual, and pdf.js reads three
 *  of them with files of their own that the app has to serve and keep. Every
 *  page here holds the same drawing, and must look like the page that holds it
 *  without any packing. The two fixtures were packed by Pillow, with OpenJPEG
 *  and libtiff. */
import { PDFDocument, PDFRawStream, concatTransformationMatrix, drawObject, type PDFName } from 'pdf-lib'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import { addFiles, droppedFile, openApp, startApp, underServiceWorker, type ServedApp } from './app-harness'
import { cameraPhoto, fixtureBytes, makePdf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

const [WIDTH, HEIGHT] = [64, 80]
const isBlack = (x: number, y: number): boolean => (x < 32 && y < 40) || (x >= 40 && x <= 55 && y >= 60 && y <= 70)

/** A page that one image fills, with the image as the file is to hold it. */
async function scan(bytes: Uint8Array, dict: Record<string, string | number | object>): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([WIDTH * 4, HEIGHT * 4])
  const image = doc.context.register(PDFRawStream.of(doc.context.obj({
    Type: 'XObject', Subtype: 'Image', Width: WIDTH, Height: HEIGHT, ColorSpace: 'DeviceGray', BitsPerComponent: 1, ...dict,
  } as Parameters<typeof doc.context.obj>[0]) as ReturnType<typeof doc.context.obj> & PDFRawStream['dict'], bytes))
  const name: PDFName = page.node.newXObject('Image', image)
  page.pushOperators(concatTransformationMatrix(WIDTH * 4, 0, 0, HEIGHT * 4, 0, 0), drawObject(name))
  return doc.save()
}

const plain = () => scan(Uint8Array.from({ length: (WIDTH / 8) * HEIGHT }, (_, at) => {
  const [x, y] = [(at % (WIDTH / 8)) * 8, Math.floor(at / (WIDTH / 8))]
  return Array.from({ length: 8 }, (__, bit) => (isBlack(x + bit, y) ? 0 : 1)).reduce((sum: number, value) => sum * 2 + value, 0)
}), {})

/** The fax data as JBIG2, which can hold it as it is: one part that says how
 *  large the page is, and one with the region. */
function jbig2(fax: Uint8Array): Uint8Array {
  const words = (...values: number[]) => Buffer.concat(values.map((value) => { const word = Buffer.alloc(4); word.writeUInt32BE(value); return word }))
  const part = (number: number, type: number, body: Buffer) => Buffer.concat([words(number), Buffer.from([type, 0, 1]), words(body.length), body])
  return Buffer.concat([
    part(0, 48, Buffer.concat([words(WIDTH, HEIGHT, 0, 0), Buffer.from([0, 0, 0])])),
    part(1, 38, Buffer.concat([words(WIDTH, HEIGHT, 0, 0), Buffer.from([0, 1]), fax])),
  ])
}

const KINDS: Record<string, () => Promise<Uint8Array>> = {
  'JPEG 2000': () => scan(fixtureBytes('scan.jp2'), { BitsPerComponent: 8, Filter: 'JPXDecode' }),
  fax: () => scan(fixtureBytes('scan.g4'), { Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: WIDTH, Rows: HEIGHT } }),
  JBIG2: () => scan(jbig2(fixtureBytes('scan.g4')), { Filter: 'JBIG2Decode' }),
}

/** How far the pictures on the board are from the first one, from 0 to 255. */
async function awayFromFirst(page: Page): Promise<number[]> {
  await page.waitForFunction(() => document.querySelector('.thumb-box.pending') === null)
  return page.evaluate(() => {
    const dots = [...document.querySelectorAll('.thumb-box')].map((box) => {
      const canvas = box.querySelector('canvas')
      if (canvas === null) throw new Error('a page has no picture')
      const small = new OffscreenCanvas(32, 40).getContext('2d')
      small?.drawImage(canvas, 0, 0, 32, 40)
      return [...small?.getImageData(0, 0, 32, 40).data ?? []]
    })
    return dots.slice(1).map((other) => other.reduce((sum, value, at) => sum + Math.abs(value - (dots[0]?.[at] ?? 0)), 0) / other.length)
  })
}

it.each(Object.keys(KINDS))('shows a page scanned as %s', async (kind) => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  const make = KINDS[kind] as () => Promise<Uint8Array>
  await addFiles(page, [droppedFile('plain.pdf', await plain()), droppedFile('scan.pdf', await make()), droppedFile('empty.pdf', await makePdf([[256, 320]]))])
  const [same, empty] = await awayFromFirst(page) as [number, number]
  expect(same).toBeLessThan(6)
  expect(empty, 'an empty page is something else').toBeGreaterThan(30)
  await page.context().close()
})

it('shows a scan also without a network, once one like it was shown', async () => {
  const own = await startApp({ engine: false })
  const page = await openApp(await own.browser.newContext(), own.origin)
  await underServiceWorker(page)
  const files = [droppedFile('plain.pdf', await plain()), ...await Promise.all(Object.entries(KINDS).map(async ([kind, make]) => droppedFile(`${kind}.pdf`, await make())))]
  await addFiles(page, files)
  expect(Math.max(...await awayFromFirst(page))).toBeLessThan(6)
  await own.goDark()
  const again = await openApp(page.context(), own.origin)
  await addFiles(again, files)
  expect(Math.max(...await awayFromFirst(again))).toBeLessThan(6)
  await own.stop()
})

/** A camera marks how it was held, and a PDF does not look at that mark. A
 *  browser does, so a picture that is drawn by the browser must not have it. */
it('shows a photo in a PDF as the file shows it, whatever the camera wrote', async () => {
  const withPhoto = async (way: number): Promise<Uint8Array> => {
    const doc = await PDFDocument.create()
    const photo = await doc.embedJpg(cameraPhoto(way))
    doc.addPage([320, 400]).drawImage(photo, { x: 0, y: 0, width: 320, height: 400 })
    return doc.save()
  }
  const page = await openApp(await app.browser.newContext(), app.origin)
  await addFiles(page, await Promise.all([1, 3, 6, 8].map(async (way) => droppedFile(`${way}.pdf`, await withPhoto(way)))))
  const away = await awayFromFirst(page)
  expect(Math.max(...away), away.join(' ')).toBeLessThan(6)
  await page.context().close()
})

/** The newest of what pdf.js calls. Browsers that people still use have none of
 *  it, so the build of pdf.js in the app has to bring its own. */
const TOO_NEW = `
  for (const kind of [Map, WeakMap]) for (const name of ['getOrInsert', 'getOrInsertComputed']) delete kind.prototype[name]
  for (const name of ['toHex', 'toBase64', 'setFromHex', 'setFromBase64']) delete Uint8Array.prototype[name]
  for (const name of ['fromHex', 'fromBase64']) delete Uint8Array[name]
  delete Math.sumPrecise; delete Promise.try; delete URL.parse; delete Iterator.prototype.some
`

it('draws pages in a browser of a year or two ago', async () => {
  const context = await app.browser.newContext({ serviceWorkers: 'block' })
  let workers = 0
  await context.addInitScript(TOO_NEW)
  await context.route('**/lazy/pdf.worker*', async (route) => {
    workers += 1
    const response = await route.fetch()
    await route.fulfill({ response, body: TOO_NEW + await response.text() })
  })
  const page = await openApp(context, app.origin)
  await addFiles(page, [droppedFile('plain.pdf', await plain()), droppedFile('fax.pdf', await (KINDS.fax as () => Promise<Uint8Array>)())])
  expect(await awayFromFirst(page)).toEqual([expect.closeTo(0, -1)])
  expect(workers, 'the workers had none of it either').toBeGreaterThan(0)
  await context.close()
})
