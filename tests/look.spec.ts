/** Seeing one page large: from the sign in its corner everywhere, and from the
 *  page itself with a mouse. Dragging a page stays what it was. */
import type { BrowserContextOptions, Page } from 'playwright'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, droppedFile, openApp, startApp, tileCount, type ServedApp } from './app-harness'
import { fixtureBytes, makePdf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

/** A board of an upright page, a wide page and a picture. */
async function board(options: BrowserContextOptions = {}): Promise<Page> {
  const page = await openApp(await app.browser.newContext({ serviceWorkers: 'block', ...options }), app.origin)
  page.setDefaultTimeout(10_000)
  await addFiles(page, [
    droppedFile('report.pdf', await makePdf([[300, 400], [800, 400]])),
    droppedFile('logo.png', fixtureBytes('logo.png')),
  ])
  await page.waitForFunction(() => document.querySelector('.thumb-box.pending') === null)
  return page
}

const isOpen = (page: Page) => page.locator('dialog.look').isVisible()
const drawn = (page: Page) => page.waitForSelector('.look-stage [data-drawn=large]')
const caption = async (page: Page) => (await page.locator('.look-bar p').innerText()).replace(/\s+/g, ' ').trim()

/** The page that is shown large, as it is seen: after any turn. */
const seen = (page: Page) => page.evaluate(() => {
  const picture = document.querySelector('.look-stage > *') as HTMLCanvasElement
  const stage = (document.querySelector('.look-stage') as HTMLElement).getBoundingClientRect()
  const { width, height, left, top, right, bottom } = picture.getBoundingClientRect()
  return {
    width,
    height,
    dots: picture.width,
    across: parseFloat(picture.style.width),
    inside: left >= stage.left - 1 && top >= stage.top - 1 && right <= stage.right + 1 && bottom <= stage.bottom + 1,
    fills: Math.abs(width - stage.width) < 2 || Math.abs(height - stage.height) < 2,
  }
})

it.each([
  ['a computer', {}],
  ['a phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
] as const)('has a sign in the top right corner of every page, on %s', async (_, options) => {
  const page = await board(options)
  const signs = await page.$$eval('.tile', (tiles) => tiles.map((tile) => {
    const sign = tile.querySelector('.larger') as HTMLElement
    const [at, box] = [sign.getBoundingClientRect(), (tile.querySelector('.thumb-box') as HTMLElement).getBoundingClientRect()]
    const middle = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)
    return {
      size: [at.width, at.height],
      corner: [Math.round(box.right - at.right), Math.round(at.top - box.top)],
      onTop: middle !== null && sign.contains(middle),
      says: sign.getAttribute('aria-label'),
    }
  }))
  expect(signs).toEqual([1, 2, 3].map((number) => (
    { size: [44, 44], corner: [0, 0], onTop: true, says: `Show page ${number} large` })))
})

it('shows the page as large as the window allows, with a drawing made for that size', async () => {
  const page = await board({ deviceScaleFactor: 2 })
  await page.locator('.larger').first().click()
  await drawn(page)
  const upright = await seen(page)
  expect(upright).toMatchObject({ inside: true, fills: true })
  expect(upright.width / upright.height).toBeCloseTo(300 / 400, 1)
  expect(upright.dots).toBeGreaterThanOrEqual(Math.floor(upright.across * 2) - 1)
  expect(await caption(page)).toBe('Page 1 of 3 report.pdf 1/2')
  await page.keyboard.press('Escape')
  expect(await isOpen(page)).toBe(false)

  // Turned as it is on the board, and drawn again when the window changes.
  await page.locator('.rotate').nth(1).click()
  await page.locator('.larger').nth(1).click()
  await drawn(page)
  expect((await seen(page)).width / (await seen(page)).height).toBeCloseTo(400 / 800, 1)
  const before = `${(await seen(page)).across}px`
  await page.setViewportSize({ width: 500, height: 900 })
  await page.waitForFunction((width) => (document.querySelector('.look-stage [data-drawn=large]') as HTMLCanvasElement | null)
    ?.style.width !== width, before)
  await drawn(page)
  expect(await seen(page)).toMatchObject({ inside: true, fills: true })
})

it('goes to the next page and the one before, and comes back to the page in view', async () => {
  const page = await board()
  await page.locator('.larger').first().click()
  expect(await page.locator('.look-earlier').isDisabled()).toBe(true)
  await page.keyboard.press('ArrowRight')
  expect(await caption(page)).toBe('Page 2 of 3 report.pdf 2/2')
  await page.locator('.look-later').click()
  expect(await caption(page)).toBe('Page 3 of 3 logo.png')
  // The button that was pressed is off now. The keyboard is not lost with it.
  expect(await page.locator('.look-later').isDisabled()).toBe(true)
  expect(await page.evaluate(() => document.activeElement?.className)).toBe('look-close')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  expect(await caption(page)).toBe('Page 2 of 3 report.pdf 2/2')
  await page.locator('.look-close').click()
  expect(await isOpen(page)).toBe(false)
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Show page 2 large')
})

it('shows the page it was asked for last, whichever drawing is ready last', async () => {
  const page = await board()
  await page.locator('.larger').first().click()
  await page.waitForSelector('dialog.look')
  await page.evaluate(() => {
    const dialog = document.querySelector('dialog.look') as HTMLElement
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight']) {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key }))
    }
  })
  await drawn(page)
  const wide = await seen(page)
  expect(wide.width / wide.height).toBeCloseTo(2, 1)
  expect(await page.locator('.look-stage > *').count()).toBe(1)
})

it('opens from the page itself with a mouse, and closes beside the page', async () => {
  const page = await board()
  await page.locator('.thumb-box').first().dblclick()
  await page.waitForSelector('dialog.look')
  expect(await page.locator('dialog').count(), 'also when it is clicked twice').toBe(1)
  await drawn(page)
  await page.locator('.look-stage > canvas').click()
  expect(await isOpen(page), 'a click on the page is not beside it').toBe(true)
  await page.locator('.look-stage').click({ position: { x: 4, y: 4 } })
  expect(await isOpen(page)).toBe(false)
})

it('does not open when a page is dragged', async () => {
  const page = await board()
  await page.locator('.tile').first().dragTo(page.locator('.tile').nth(2), { targetPosition: { x: 190, y: 40 } })
  expect(await page.locator('.tile-name').allTextContents()).toEqual(['report.pdf', 'logo.png', 'report.pdf'])
  expect(await page.locator('dialog').count()).toBe(0)
})

it('opens on a phone from the sign, and not from a finger on the page', async () => {
  const page = await board({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await page.locator('.thumb-box').first().tap({ position: { x: 30, y: 90 } })
  await page.locator('.larger').nth(1).tap()
  await drawn(page)
  // Had the first tap opened it too, this would be page 1.
  expect(await caption(page)).toBe('Page 2 of 3 report.pdf 2/2')
  expect(await seen(page)).toMatchObject({ inside: true, fills: true })
})

it('gives the keyboard back in the same step as it closes', async () => {
  const page = await board()
  await page.locator('.larger').nth(2).click()
  await page.waitForSelector('dialog.look')
  const after = await page.evaluate(() => {
    (document.querySelector('.look-close') as HTMLElement).click()
    const back = document.activeElement?.getAttribute('aria-label')
    const first = document.querySelector('.tile') as HTMLElement
    first.focus()
    return new Promise<unknown>((resolve) => {
      setTimeout(() => resolve({ back, stays: document.activeElement === first }), 100)
    })
  })
  expect(after).toEqual({ back: 'Show page 3 large', stays: true })
})

it('leaves the board alone while it is open', async () => {
  const page = await board()
  await page.locator('.delete').nth(2).click()
  await page.locator('.larger').first().click()
  await page.waitForSelector('dialog.look')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await tileCount(page)).toBe(2)
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await tileCount(page)).toBe(3)
})

it('says so when it has no picture of the page', async () => {
  const context = await app.browser.newContext({ serviceWorkers: 'block' })
  await context.route('**/lazy/**', (route) => route.abort())
  const page = await openApp(context, app.origin)
  await addFiles(page, [droppedFile('one.pdf', await makePdf([[300, 400]]))])
  await page.locator('.larger').click()
  expect(await page.locator('.look-stage p').textContent()).toBe('No picture of this page. It will still be in the PDF.')
})
