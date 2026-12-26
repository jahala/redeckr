/** The whole job in Firefox, and in WebKit, which is what Safari is made of.
 *  On a host like GitHub Pages, because that asks the most of a browser.
 *
 *  LibreOffice draws with WebGL, from a worker, and stops without it. On Linux,
 *  Firefox has that only with a screen, so CI gives it a virtual one. WebKit for
 *  Linux never has it. Safari does, so WebKit is tested on a Mac
 *  (.github/workflows/safari.yml). */
import { deflateSync } from 'node:zlib'
import { firefox, webkit } from 'playwright'
import { expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, exportedPdf, openApp, refusals, startApp } from './app-harness'
import { filtered, fixtureBytes, holdsText, makePdf, pdfTextByPage, pngOf } from './helpers'
import { docx } from './word-files'

/** A picture that gets less solid towards the bottom. */
const SEE_THROUGH = pngOf({
  width: 60,
  height: 80,
  depth: 8,
  type: 6,
  packed: deflateSync(filtered(Array.from({ length: 80 }, (_, y) => Uint8Array.from({ length: 240 }, (_unused, at) => (at % 4 === 3 ? 255 - y * 2 : at))), 4)),
})

const onLinux = process.platform === 'linux'
const BROWSERS = onLinux ? [firefox] : [firefox, webkit]

it.each(BROWSERS.map((type) => [type.name(), type] as const))('merges and converts in %s', async (_name, type) => {
  const app = await startApp({ engine: true, pages: true, type, headless: !onLinux })
  try {
    const page = await openApp(await app.browser.newContext(), app.origin)
    await page.waitForFunction(() => crossOriginIsolated && document.readyState === 'complete')
    await addFiles(page, [
      droppedFile('one.pdf', await makePdf([[300, 400]])),
      droppedFile('photo.jpg', fixtureBytes('photo.jpg')),
      await corpusFile('memo.docx'),
      // LibreOffice starts again for this one, with another font.
      droppedFile('thai.docx', docx(['ภาษาไทย'])),
      droppedFile('see-through.png', SEE_THROUGH),
    ])
    expect(await refusals(page)).toEqual([])
    await page.locator('.later').first().click()
    const pdf = await exportedPdf(page)
    const pages = await pdfTextByPage(pdf)
    expect(pages).toHaveLength(6)
    expect(pages[2]).toContain('Internal memo')
    expect(await holdsText(pdf, 'NotoSansThai')).toBe(true)
    // The browser split the picture itself, and did not leave it to pdf-lib.
    expect(await holdsText(pdf, '/Predictor 15')).toBe(true)
  } finally {
    await app.stop()
  }
}, 200_000)
