/** The app as it is put together, used the way a person uses it.
 *
 *  Every part has tests of its own. These hold the wiring between them, all of
 *  which is in src/ui/main.ts: a part nobody connected passes its own tests and
 *  does nothing on the page. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import type { Page } from 'playwright'
import {
  addFiles,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  settled,
  startApp,
  type DroppedFile,
  type ServedApp,
} from './app-harness'
import { fixtureBytes, makePdf, pageSizesOf } from './helpers'
import { OFFICE_EXTENSIONS } from '../src/core/office'

let app: ServedApp
let page: Page

beforeAll(async () => {
  app = await startApp({ engine: false })
})

afterAll(async () => {
  await app?.stop()
})

beforeEach(async () => {
  page = await openApp(await app.browser.newContext(), app.origin)
})

afterEach(async () => {
  await page.context().close()
})

/** Three pages of three sizes, so each can be told apart in the export. */
async function threePages(): Promise<DroppedFile> {
  return droppedFile('three.pdf', await makePdf([[300, 400], [310, 410], [320, 420]]))
}

it('opens the file picker from the button, and offers every format the app reads', async () => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#start')])
  expect(chooser.isMultiple()).toBe(true)
  const offered = (await page.getAttribute('#file-input', 'accept'))?.split(',') ?? []
  for (const extension of ['pdf', 'jpg', 'jpeg', 'png', ...OFFICE_EXTENSIONS]) {
    expect(offered).toContain(`.${extension}`)
  }

  await chooser.setFiles([await threePages()])
  await settled(page)
  expect(await page.locator('.tile').count()).toBe(3)
})

it('takes the same file twice in a row', async () => {
  await addFiles(page, [await threePages()])
  // A browser says nothing when the file picked is the one the input still holds.
  expect(await page.inputValue('#file-input')).toBe('')
  await addFiles(page, [await threePages()])
  expect(await page.locator('.tile').count()).toBe(6)
})

it('takes files dropped anywhere on the page', async () => {
  const file = await threePages()
  const transfer = await page.evaluateHandle(({ name, bytes }) => {
    const carried = new DataTransfer()
    carried.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }))
    return carried
  }, { name: file.name, bytes: [...file.buffer] })

  await page.dispatchEvent('#board', 'dragover', { dataTransfer: transfer })
  expect(await page.getAttribute('body', 'class')).toContain('dragging-files')
  await page.dispatchEvent('#board', 'drop', { dataTransfer: transfer })
  await settled(page)

  expect(await page.locator('.tile').count()).toBe(3)
  expect(await page.getAttribute('body', 'class')).not.toContain('dragging-files')
})

it('draws a picture of every page', async () => {
  await addFiles(page, [await threePages(), droppedFile('logo.png', fixtureBytes('logo.png'))])
  await page.waitForFunction(() => document.querySelector('.thumb-box.pending') === null)
  expect(await page.locator('.thumb-box canvas').count(), 'PDF pages').toBe(3)
  expect(await page.locator('.thumb-box img').count(), 'images').toBe(1)
  expect(await page.locator('.thumb-box.failed').count()).toBe(0)
})

it('exports what is on the board: dragged, rotated and with a page removed', async () => {
  await addFiles(page, [await threePages()])
  const tile = page.locator('.tile')

  // Drop the first page on the right half of the last one.
  const box = await tile.nth(2).boundingBox()
  if (box === null) throw new Error('the last page is not on screen')
  await tile.nth(0).dragTo(tile.nth(2), { targetPosition: { x: box.width - 5, y: box.height / 2 } })
  expect(await page.locator('.tile-label').allTextContents())
    .toEqual(['three.pdf2/3', 'three.pdf3/3', 'three.pdf1/3'])

  await tile.nth(1).locator('.delete').click()
  await tile.nth(1).locator('.rotate').click()

  const { PDFDocument } = await import('pdf-lib')
  const exported = await exportedPdf(page)
  expect(await pageSizesOf(exported)).toEqual([[310, 410], [300, 400]])
  const rotations = (await PDFDocument.load(exported)).getPages().map((one) => one.getRotation().angle)
  expect(rotations).toEqual([0, 90])
  await settled(page)
  expect(await page.textContent('#status')).toContain('2 pages')
})

it('says why a file was refused, keeps the others, and lets the message be closed', async () => {
  await addFiles(page, [droppedFile('locked.pdf', fixtureBytes('encrypted.pdf')), await threePages()])
  const reasons = await refusals(page)
  expect(reasons).toHaveLength(1)
  expect(reasons[0]).toMatch(/locked\.pdf.*password/)
  expect(await page.locator('.tile').count()).toBe(3)

  await page.click('#errors .dismiss')
  expect(await page.isHidden('#errors')).toBe(true)
})
