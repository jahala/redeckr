/** The question before the converter is downloaded.
 *
 *  It is 83 MB, and on a phone that can cost money. So the page asks first, and
 *  nothing of the converter comes before the answer. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import {
  addFiles,
  corpusFile,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  settled,
  startApp,
  tileCount,
  type DroppedFile,
  type ServedApp,
} from './app-harness'
import { makePdf, pageSizesOf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

const open = async (viewport = { width: 1280, height: 800 }): Promise<Page> => {
  app.forget()
  return openApp(await app.browser.newContext({ serviceWorkers: 'block', viewport }), app.origin)
}

/** Add files and wait for the question. */
async function addAndWait(page: Page, files: readonly DroppedFile[]): Promise<void> {
  await page.setInputFiles('#file-input', [...files])
  await page.waitForSelector('#ask:not([hidden])')
}

const words = async (page: Page, part: string) => (await page.locator(part).innerText()).replace(/\s+/g, ' ').trim()
const pdf = async (width: number) => droppedFile(`${width}.pdf`, await makePdf([[width, 400]]))
const focused = (page: Page) => page.evaluate(() => document.activeElement?.id)

/** What was fetched of the converter: everything but the list of what there is. */
const fetched = () => app.served().map(({ path }) => path).filter((path) => path.startsWith('/engine/') && path !== '/engine/engine.json')

it('asks before a byte of the converter is fetched, and leaves the file out when told to', async () => {
  const page = await open()
  await addAndWait(page, [await corpusFile('memo.docx')])
  expect(await words(page, '#ask')).toBe('Word files need a converter of 83 MB. It is downloaded once. Download Leave this file out')
  expect(await page.textContent('#live'), 'said out loud').toContain('Word files need a converter of 83 MB')
  expect(await page.isVisible('#busy')).toBe(false)
  expect(await page.isVisible('#strip')).toBe(false)
  expect(fetched()).toEqual([])

  await page.click('#ask-no')
  await settled(page)
  expect(fetched()).toEqual([])
  expect(await refusals(page), 'that is no error').toEqual([])
  expect(await page.isVisible('#errors')).toBe(false)
  expect(await page.isVisible('#start'), 'back where it began').toBe(true)
  expect(await page.textContent('#live')).toBe('memo.docx was left out.')
  await page.context().close()
})

it('asks once for all the files that need it, and adds the others', async () => {
  const page = await open()
  await addAndWait(page, [await pdf(301), await corpusFile('memo.docx'), await pdf(302), await corpusFile('budget.xlsx')])
  expect(await words(page, '#ask')).toBe('Office files need a converter of 83 MB. It is downloaded once. Download Leave these 2 files out')
  // More can be dropped while the question stands.
  await page.setInputFiles('#file-input', [await corpusFile('deck.pptx'), await pdf(303)])
  expect(await words(page, '#ask-no')).toBe('Leave these 3 files out')
  await page.click('#ask-no')
  await settled(page)
  expect(await page.isVisible('#ask')).toBe(false)
  expect(await refusals(page)).toEqual([])
  expect(await page.textContent('#live')).toBe('3 pages added, 3 on the board. 3 files were left out.')
  expect((await pageSizesOf(await exportedPdf(page))).map(([width]) => width)).toEqual([301, 302, 303])
  expect(fetched()).toEqual([])

  // It is a new question for a file that is added later.
  await addAndWait(page, [await corpusFile('deck.pptx')])
  expect(await words(page, '#ask')).toBe('PowerPoint files need a converter of 83 MB. It is downloaded once. Download Leave this file out')
  await page.context().close()
})

it('downloads when told to, and does not ask again', async () => {
  const page = await open()
  await addAndWait(page, [await corpusFile('memo.docx')])
  await page.click('#ask-yes')
  await page.waitForSelector('#busy:not([hidden])')
  await settled(page)
  expect(await tileCount(page)).toBe(2)
  expect(fetched()).toContain('/engine/lowa/soffice.wasm.1')

  await page.evaluate(() => {
    const ask = document.getElementById('ask') as HTMLElement
    new MutationObserver(() => { if (!ask.hidden) document.title = 'asked again' }).observe(ask, { attributes: true })
  })
  await addFiles(page, [await corpusFile('letter.docx')])
  expect(await refusals(page)).toEqual([])
  expect(await page.title()).not.toBe('asked again')
  await page.context().close()
})

it('can be answered with the keyboard, and gives the place back', async () => {
  const page = await open()
  await page.focus('#start')
  await addAndWait(page, [await corpusFile('memo.docx')])
  expect(await focused(page)).toBe('ask-yes')
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('ask-no')
  await page.keyboard.press('Enter')
  await settled(page)
  expect(await focused(page)).toBe('start')
  await page.context().close()
})

it.each([[1280, 800], [390, 844], [320, 640]])('is in sight and readable in a window of %i by %i, on both screens', async (width, height) => {
  const page = await open({ width, height })
  const look = async (): Promise<void> => {
    await addAndWait(page, [await corpusFile('memo.docx')])
    for (const part of ['#ask-text', '#ask-yes', '#ask-no']) {
      const box = await page.locator(part).boundingBox()
      expect(box, part).not.toBeNull()
      expect(box!.x, part).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width, part).toBeLessThanOrEqual(width)
      expect(box!.y, part).toBeGreaterThanOrEqual(0)
      expect(box!.y + box!.height, part).toBeLessThanOrEqual(height)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.click('#ask-no')
    await settled(page)
  }
  await look()
  await addFiles(page, [droppedFile('many.pdf', await makePdf(Array.from({ length: 24 }, () => [300, 400] as const)))])
  // Somebody who looks at the last pages still sees the question.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await look()
  await page.context().close()
})
