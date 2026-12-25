/** How the pictures of the pages are drawn: a few at a time, and sharp. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { PDFDocument, rgb } from 'pdf-lib'
import type { Page } from 'playwright'
import { addFiles, droppedFile, openApp, startApp, type ServedApp } from './app-harness'
import { makePdf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

/** A scanned page takes some thirty megabytes while it is drawn. A hundred of
 *  them at once took three to five gigabytes, which closes the tab on a small
 *  computer. */
it('draws no more than a few of a hundred pages at once', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin, () => {
    const begun = new Set<Element>()
    const create = document.createElement.bind(document)
    let most = 0
    document.createElement = ((name: string) => {
      const element = create(name)
      if (name === 'canvas') {
        begun.add(element)
        most = Math.max(most, begun.size)
        Object.assign(window, { most })
      }
      return element
    }) as typeof document.createElement
    // A preview is done when it is put on the board.
    new MutationObserver(() => {
      for (const canvas of begun) if (canvas.isConnected) begun.delete(canvas)
    }).observe(document, { childList: true, subtree: true })
  })
  await addFiles(page, [droppedFile('scans.pdf', await makePdf(Array.from({ length: 100 }, () => [300, 400] as const)))])
  await page.waitForFunction(() => document.querySelectorAll('.thumb-box canvas').length === 100)
  const most = await page.evaluate(() => (window as unknown as { most: number }).most)
  expect(most).toBeGreaterThan(0)
  expect(most).toBeLessThanOrEqual(4)
})

it('keeps a page once on a sharp screen, where it is shown as it was drawn', async () => {
  const context = await app.browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } })
  const page = await openApp(context, app.origin, () => {
    let copies = 0
    window.OffscreenCanvas = new Proxy(OffscreenCanvas, {
      construct: (canvas, [width, height]: [number, number]) => {
        copies += 1
        Object.assign(window, { copies })
        return new canvas(width, height)
      },
    })
    Object.assign(window, { copies })
  })
  await addFiles(page, [droppedFile('two.pdf', await makePdf([[300, 400], [300, 400]]))])
  await page.waitForFunction(() => document.querySelector('.thumb-box.pending') === null)
  const afterTwoFrames = () => page.evaluate(async () => {
    for (const _ of [1, 2]) await new Promise((resolve) => { requestAnimationFrame(resolve) })
    return (window as unknown as { copies: number }).copies
  })
  expect(await afterTwoFrames()).toBe(0)
  // The recorder works: a small window has pages that are shown much smaller.
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await afterTwoFrames()).toBeGreaterThan(0)
  await context.close()
})

const LINES = 40

/** A page of upright lines, all alike and as thin as print gets. */
async function ruledPage(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  for (let line = 0; line < LINES; line += 1) {
    const x = 22.5 + line * 14.23
    page.drawLine({ start: { x, y: 0 }, end: { x, y: 800 }, thickness: 0.75, color: rgb(0, 0, 0) })
  }
  return doc.save()
}

/** How much of every line on the first page the screen shows, in black dots. */
async function linesOnScreen(page: Page): Promise<number[]> {
  const picture = page.locator('.thumb-box canvas').first()
  const { x, y, width } = await picture.boundingBox() ?? { x: 0, y: 0, width: 0 }
  const shot = await page.screenshot({ clip: { x, y: y + 100, width, height: 8 } })
  return page.evaluate(async ({ png, lines }) => {
    const seen = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
    const context = new OffscreenCanvas(seen.width, 1).getContext('2d')
    if (context === null) throw new Error('no canvas')
    context.drawImage(seen, 0, -4)
    const { data } = context.getImageData(0, 0, seen.width, 1)
    const dark = Array.from({ length: seen.width }, (_, dot) => 1 - (data[dot * 4] ?? 255) / 255)
    return Array.from({ length: lines }, (_, line) => {
      const middle = ((22.5 + line * 14.23) / 600) * seen.width
      const near = dark.filter((_, dot) => Math.abs(dot + 0.5 - middle) < (7 / 600) * seen.width)
      return near.reduce((sum, value) => sum + value, 0)
    })
  }, { png: shot.toString('base64'), lines: LINES })
}

it.each([1, 1.5, 2])('shows every thin line of a page, on a screen with %d dots to the pixel', async (dots) => {
  const context = await app.browser.newContext({ deviceScaleFactor: dots, viewport: { width: 1440, height: 900 } })
  const page = await openApp(context, app.origin)
  await addFiles(page, [droppedFile('ruled.pdf', await ruledPage())])
  await page.waitForFunction(() => document.querySelector('.thumb-box.pending') === null)
  // Also after the window, and with it every picture, has got another size.
  for (const width of [1440, 1303]) {
    await page.setViewportSize({ width, height: 900 })
    const ink = await linesOnScreen(page)
    const told = ink.map((value) => value.toFixed(2)).join(' ')
    expect(Math.min(...ink) / Math.max(...ink), `${width} wide: ${told}`).toBeGreaterThan(0.8)
  }
  await context.close()
})
