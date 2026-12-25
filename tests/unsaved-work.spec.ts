/** Nothing a person put on the board goes missing without a word.
 *
 *  A slow file is made here by holding back the answer to the app's first
 *  question about the converter, so nothing depends on how fast a machine is. */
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
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

/** Drop files on the board, which works at any time: the button does not. */
async function drop(page: Page, files: readonly DroppedFile[]): Promise<void> {
  const data = files.map(({ name, mimeType, buffer }) => ({ name, mimeType, bytes: [...buffer] }))
  const transfer = await page.evaluateHandle((dropped) => {
    const holder = new DataTransfer()
    for (const { name, mimeType, bytes } of dropped) {
      holder.items.add(new File([new Uint8Array(bytes)], name, { type: mimeType }))
    }
    return holder
  }, data)
  await page.dispatchEvent('#board', 'drop', { dataTransfer: transfer })
}

/** Hold the app at its first question about the converter until `release`. */
async function heldConverter(page: Page): Promise<{ asked: Promise<unknown>; release: () => void }> {
  let release = (): void => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/engine/engine.json', async (route) => {
    await held
    await route.continue()
  })
  return { asked: page.waitForRequest('**/engine/engine.json'), release: () => release() }
}

it('files dropped while others are read wait their turn, and so does the export', async () => {
  const page = await openApp(await app.browser.newContext({ serviceWorkers: 'block' }), app.origin)
  const { asked, release } = await heldConverter(page)
  const pdf = async (name: string, width: number) => droppedFile(name, await makePdf([[width, 400]]))

  await drop(page, [await corpusFile('memo.docx'), await pdf('first.pdf', 301)])
  await asked
  await drop(page, [droppedFile('broken.pdf', Buffer.from('%PDF-1.7 broken')), await pdf('second.pdf', 302)])
  // Long enough for the second drop to be read, if it did not wait.
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 300) }))
  expect(await page.isDisabled('#export'), 'the pack is not complete yet').toBe(true)
  expect(await page.evaluate(() => document.body.dataset.phase)).toBe('loading')

  release()
  await settled(page)
  expect(await pageSizesOf(await exportedPdf(page)), 'in the order they were dropped').toEqual([[301, 400], [302, 400]])
  const reasons = await refusals(page)
  expect(reasons, 'no refusal is replaced by the next').toHaveLength(2)
  expect(reasons.join(' ')).toMatch(/memo\.docx.*broken\.pdf/)
})

it('an old refusal goes when new files are added', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await addFiles(page, [droppedFile('broken.pdf', Buffer.from('%PDF-1.7 broken'))])
  expect(await page.isVisible('#errors')).toBe(true)
  await addFiles(page, [droppedFile('good.pdf', await makePdf([[300, 400]]))])
  expect(await page.isVisible('#errors')).toBe(false)
})

it('leaving asks first when there are pages that were not exported', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  const asked: string[] = []
  page.on('dialog', (dialog) => {
    asked.push(dialog.type())
    void dialog.accept()
  })
  const reload = async (): Promise<string[]> => {
    asked.length = 0
    await page.reload()
    await page.waitForFunction(() => document.body.dataset.phase === 'empty')
    return [...asked]
  }
  // A browser only asks on behalf of a page that somebody has used.
  const use = () => page.locator('.tile').first().click()

  await page.click('h1')
  expect(await reload(), 'an empty board is no loss').toEqual([])

  await addFiles(page, [droppedFile('a.pdf', await makePdf([[300, 400], [300, 400]]))])
  await use()
  expect(await reload()).toEqual(['beforeunload'])

  await addFiles(page, [droppedFile('a.pdf', await makePdf([[300, 400], [300, 400]]))])
  await exportedPdf(page)
  await settled(page)
  expect(await reload(), 'it was exported').toEqual([])

  await addFiles(page, [droppedFile('a.pdf', await makePdf([[300, 400], [300, 400]]))])
  await exportedPdf(page)
  await settled(page)
  await page.locator('.rotate').first().click()
  expect(await reload(), 'and then changed').toEqual(['beforeunload'])
  expect(await tileCount(page)).toBe(0)
})
