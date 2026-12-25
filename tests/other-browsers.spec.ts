/** The whole job in Firefox, and in WebKit, which is what Safari is made of.
 *  On a host like GitHub Pages, because that asks the most of a browser.
 *
 *  LibreOffice draws with WebGL, from a worker, and stops without it. On Linux,
 *  Firefox has that only with a screen, so CI gives it a virtual one. WebKit for
 *  Linux never has it. Safari does, so WebKit is tested on a Mac
 *  (.github/workflows/safari.yml). */
import { firefox, webkit } from 'playwright'
import { expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, exportedPdf, openApp, refusals, startApp } from './app-harness'
import { fixtureBytes, makePdf, pdfTextByPage } from './helpers'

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
    ])
    expect(await refusals(page)).toEqual([])
    await page.locator('.later').first().click()
    const pages = await pdfTextByPage(await exportedPdf(page))
    expect(pages).toHaveLength(4)
    expect(pages[2]).toContain('Internal memo')
  } finally {
    await app.stop()
  }
}, 200_000)
