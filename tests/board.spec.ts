/** The board, as a person with a mouse uses it: which page is which, moving
 *  one without dragging, and getting back one that was removed. */
import type { BrowserContext, Page } from 'playwright'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, droppedFile, exportedPdf, openApp, startApp, tileCount, type ServedApp } from './app-harness'
import { fixtureBytes, makePdf, pageSizesOf } from './helpers'

const NAME = 'quarterly-report-from-the-finance-department.pdf'
let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

async function open(context?: BrowserContext): Promise<Page> {
  const page = await openApp(context ?? await app.browser.newContext(), app.origin)
  page.setDefaultTimeout(10_000)
  return page
}

/** A board of five pages, each with a width of its own. */
async function board(): Promise<Page> {
  const page = await open()
  await addFiles(page, [droppedFile(NAME, await makePdf([[301, 400], [302, 400], [303, 400], [304, 400], [305, 400]]))])
  return page
}

/** The page numbers on the board, in order. */
async function order(page: Page): Promise<string> {
  return (await page.locator('.tile-page').allTextContents()).map((text) => text.split('/')[0]).join('')
}

const focused = (page: Page) => page.evaluate(() => document.activeElement?.className)

it('shows which page each tile is, however long the name of the file', async () => {
  const page = await board()
  const tiles = await page.$$eval('.tile', (all) => all.map((tile) => {
    const part = (name: string) => tile.querySelector(name) as HTMLElement
    const [name, number, ordinal, picture] = ['.tile-name', '.tile-page', '.tile-ordinal', '.thumb-box'].map(part)
    return {
      nameIsCut: name!.scrollWidth > name!.clientWidth,
      numberIsWhole: number!.scrollWidth <= number!.clientWidth + 1
        && number!.getBoundingClientRect().right <= tile.getBoundingClientRect().right,
      ordinalIsOffThePicture: ordinal!.getBoundingClientRect().top >= picture!.getBoundingClientRect().bottom,
    }
  }))
  expect(tiles).toHaveLength(5)
  for (const tile of tiles) {
    expect(tile).toEqual({ nameIsCut: true, numberIsWhole: true, ordinalIsOffThePicture: true })
  }
})

it('moves a page with single clicks, and stays on it', async () => {
  const page = await board()
  await page.locator('.later').first().click()
  await page.locator('.later').nth(1).click()
  expect(await order(page)).toBe('23145')
  expect(await page.textContent('#live')).toContain('position 3 of 5')
  // From the keyboard, the same button carries the same page on.
  await page.locator('.tile').nth(2).locator('.later').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect(await order(page)).toBe('23451')
  // It is last now, so "later" is off. The person is still on the page.
  expect(await focused(page)).toContain('tile')
  await page.locator('.earlier').nth(4).click()
  expect(await order(page)).toBe('23415')
  expect(await page.locator('.earlier').first().isDisabled()).toBe(true)
})

it('puts a removed page back where it was, turned as it was', async () => {
  const page = await board()
  expect(await page.isVisible('#removed'), 'nothing to put back yet').toBe(false)
  await page.locator('.rotate').nth(2).click()
  await page.locator('.delete').nth(2).click()
  expect(await order(page)).toBe('1245')
  expect(await page.textContent('#removed-text')).toBe(`Removed page 3 of ${NAME}`)
  expect(await page.textContent('#live')).toContain('Put it back')

  await page.click('#put-back')
  expect(await order(page)).toBe('12345')
  expect(await page.isVisible('#removed')).toBe(false)
  expect(await focused(page), 'the person is on the page that came back').toContain('tile')
  const sizes = await pageSizesOf(await exportedPdf(page))
  expect(sizes.map(([width]) => width)).toEqual([301, 302, 303, 304, 305])
})

it('puts it back with Control+Z too, also when it was the only one left', async () => {
  const page = await board()
  for (let left = 5; left > 0; left -= 1) await page.locator('.delete').first().click()
  expect(await tileCount(page)).toBe(0)
  await page.keyboard.press('ControlOrMeta+z')
  expect(await order(page)).toBe('5')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await order(page), 'only the last one is kept').toBe('5')
})

it('the bar can be closed, and leads nowhere by itself', async () => {
  const page = await board()
  await page.locator('.delete').last().click()
  await page.click('#removed .dismiss')
  expect(await page.isVisible('#removed')).toBe(false)
  expect(await focused(page)).toContain('tile')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await order(page)).toBe('1234')
})

it('the first screen says what the app does, in words large enough to read, and what stays private', async () => {
  const page = await open()
  const headline = page.locator('#first h2')
  expect((await headline.innerText()).replace(/\s+/g, ' ')).toBe('Make one PDF out of many files.')
  expect(await page.locator('#strip').innerText()).toContain('Your files are not uploaded. They stay private, on this device.')
  expect(await headline.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(40)
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#start')])
  await chooser.setFiles([droppedFile(NAME, await makePdf([[300, 400]]))])
  await page.waitForFunction(() => document.body.dataset.phase === 'ready')
  expect(await page.isVisible('#first')).toBe(false)
  expect(await page.evaluate(() => document.activeElement?.id), 'focus stays with adding files').toBe('add-files')
})

it('a phone is not told to drop files', async () => {
  const phone = await app.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await open(phone)
  expect(await page.isVisible('#start')).toBe(true)
  expect(await page.isVisible('#drop-hint')).toBe(false)
  const desktop = await open()
  expect(await desktop.isVisible('#drop-hint')).toBe(true)
})

it('a photo is moved like any other page, and is not taken for a new file', async () => {
  const page = await open()
  const photo = (name: string) => droppedFile(name, fixtureBytes('photo.jpg'))
  await addFiles(page, [photo('one.jpg'), photo('two.jpg')])
  await page.waitForFunction(() => document.querySelectorAll('.thumb-box img').length === 2)
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.body.classList.contains('dragging-files')) Object.assign(window, { taken: true })
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  })
  const box = await page.locator('.tile').nth(1).boundingBox()
  if (box === null) throw new Error('the second page is not on screen')
  await page.locator('.thumb-box img').first().dragTo(page.locator('.tile').nth(1), { targetPosition: { x: box.width - 5, y: 40 } })
  expect(await page.locator('.tile-name').allTextContents()).toEqual(['two.jpg', 'one.jpg'])
  expect(await page.evaluate(() => 'taken' in window)).toBe(false)
})
