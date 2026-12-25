/** The file is what was on the board.
 *
 *  Each case goes onto the board and is exported, and the exported file goes
 *  onto a board of its own. The two boards must show the same pictures. That
 *  holds the app to its own preview, whatever the reason they might differ. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { PDFBool, PDFDocument, PDFName } from 'pdf-lib'
import type { Page } from 'playwright'
import {
  addFiles,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  startApp,
  type DroppedFile,
  type ServedApp,
} from './app-harness'
import { cameraPhoto, fixtureBytes, makePdf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

const COLUMNS = 24
const ROWS = 32

interface Picture {
  /** Width over height, after any turn. */
  readonly shape: number
  readonly colours: readonly number[]
}

/** Every page on the board as a small grid of colours: the page itself, cut
 *  free of the box around it, as the eye gets it after any turn. */
async function pictures(page: Page): Promise<Picture[]> {
  await page.waitForFunction(() => document.querySelector('.thumb-box.pending') === null)
  return page.evaluate(({ columns, rows }) => [...document.querySelectorAll('.thumb-box')].map((box) => {
    const shown = box.querySelector<HTMLCanvasElement | HTMLImageElement>('canvas, img')
    if (shown === null) throw new Error('a page has no preview')
    const turn = Number(/rotate\((\d+)deg\)/.exec(shown.style.transform)?.[1] ?? 0)
    const small = document.createElement('canvas')
    small.width = columns
    small.height = rows
    const context = small.getContext('2d')
    if (context === null) throw new Error('no canvas')
    context.fillStyle = 'white'
    context.fillRect(0, 0, columns, rows)
    context.translate(columns / 2, rows / 2)
    context.rotate((turn * Math.PI) / 180)
    const [width, height] = turn % 180 === 0 ? [columns, rows] : [rows, columns]
    context.imageSmoothingQuality = 'high'
    context.drawImage(shown, -width / 2, -height / 2, width, height)
    const [across, down] = shown instanceof HTMLImageElement
      ? [shown.naturalWidth, shown.naturalHeight]
      : [shown.width, shown.height]
    return {
      shape: turn % 180 === 0 ? across / down : down / across,
      colours: [...context.getImageData(0, 0, columns, rows).data].filter((_, index) => index % 4 !== 3),
    }
  }), { columns: COLUMNS, rows: ROWS })
}

/** How far apart two pictures are: 0 is the same, 255 is black against white,
 *  and a page of another shape is another page. */
function difference(a: Picture, b: Picture): number {
  if (Math.abs(a.shape / b.shape - 1) > 0.02) return Infinity
  return a.colours.reduce((sum, value, index) => sum + Math.abs(value - (b.colours[index] ?? 0)), 0) / a.colours.length
}

/** Export these files after `arrange`, and compare the two boards page by page. */
async function differences(files: readonly DroppedFile[], arrange = async (_page: Page) => {}): Promise<number[]> {
  const context = await app.browser.newContext()
  const board = await openApp(context, app.origin)
  await addFiles(board, files)
  expect(await refusals(board)).toEqual([])
  await arrange(board)
  const before = await pictures(board)
  const copy = await openApp(context, app.origin)
  await addFiles(copy, [droppedFile('pack.pdf', await exportedPdf(board))])
  const after = await pictures(copy)
  await context.close()
  expect(after).toHaveLength(before.length)
  return before.map((picture, index) => Math.round(difference(picture, after[index] as Picture)))
}

const SAME = 6

it('a photo stands the way the camera was held, for all eight ways', async () => {
  const photos = [1, 2, 3, 4, 5, 6, 7, 8].map((way) => droppedFile(`way-${way}.jpg`, cameraPhoto(way)))
  const found = await differences(photos)
  expect(found.filter((value) => value > SAME), found.join(' ')).toEqual([])
})

it('a turned page comes out turned, and a turned photo too', async () => {
  const files = [
    droppedFile('photo.jpg', cameraPhoto(6)),
    droppedFile('logo.png', fixtureBytes('logo.png')),
    droppedFile('page.pdf', await makePdf([[300, 400]])),
  ]
  const found = await differences(files, async (board) => {
    for (const tile of [0, 1, 2]) await board.locator('.rotate').nth(tile).click()
  })
  expect(found.filter((value) => value > SAME), found.join(' ')).toEqual([])
})

it('a filled-in form looks the same, whether or not it stores its looks', async () => {
  const filledIn = async (looks: boolean): Promise<Uint8Array> => {
    const doc = await PDFDocument.load(await makePdf([[300, 400]]))
    const form = doc.getForm()
    const field = form.createTextField('name')
    field.addToPage(doc.getPage(0), { x: 20, y: 40, width: 260, height: 90 })
    field.setFontSize(40)
    field.setText('MMMMMM')
    if (looks) return doc.save()
    // Some programs store the text alone and leave the drawing to the reader.
    form.updateFieldAppearances()
    for (const widget of field.acroField.getWidgets()) widget.dict.delete(PDFName.of('AP'))
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    return doc.save({ updateFieldAppearances: false })
  }
  // The preview may set such text a little higher or lower than the file does,
  // so the two forms are compared with each other, as they came out.
  const context = await app.browser.newContext()
  const board = await openApp(context, app.origin)
  await addFiles(board, [
    droppedFile('with.pdf', await filledIn(true)),
    droppedFile('without.pdf', await filledIn(false)),
  ])
  const copy = await openApp(context, app.origin)
  await addFiles(copy, [droppedFile('pack.pdf', await exportedPdf(board))])
  const [stored, bare] = await pictures(copy) as [Picture, Picture]
  expect(difference(stored, bare)).toBeLessThan(1)
  await context.close()
})

it('the comparison sees a picture that is turned the wrong way', async () => {
  const context = await app.browser.newContext()
  const board = await openApp(context, app.origin)
  await addFiles(board, [1, 3, 6].map((way) => droppedFile(`way-${way}.jpg`, cameraPhoto(way))))
  const [plain, over, aside] = await pictures(board) as [Picture, Picture, Picture]
  expect(difference(plain, over)).toBeGreaterThan(SAME * 3)
  expect(difference(plain, aside)).toBeGreaterThan(SAME * 3)
  await context.close()
})

it('a turned preview stays inside its box', async () => {
  const context = await app.browser.newContext()
  const board = await openApp(context, app.origin)
  await addFiles(board, [
    droppedFile('pages.pdf', await makePdf([[300, 400], [400, 300], [200, 900]])),
    droppedFile('photo.jpg', cameraPhoto(1)),
  ])
  for (const tile of [0, 1, 2, 3]) await board.locator('.rotate').nth(tile).click()
  await pictures(board)
  const outside = await board.evaluate(async () => {
    await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {})))
    return [...document.querySelectorAll('.thumb-box')].map((box) => {
      const frame = box.getBoundingClientRect()
      const shown = box.firstElementChild?.getBoundingClientRect() ?? new DOMRect()
      return Math.round(Math.max(frame.left - shown.left, shown.right - frame.right, frame.top - shown.top, shown.bottom - frame.bottom))
    })
  })
  expect(outside.filter((pixels) => pixels > 0), outside.join(' ')).toEqual([])
  await context.close()
})
