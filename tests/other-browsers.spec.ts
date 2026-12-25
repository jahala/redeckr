/** The whole job in Firefox, and in WebKit, which is what Safari is made of.
 *  On a host like GitHub Pages, because that asks the most of a browser. */
import { firefox, webkit } from 'playwright'
import { expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, exportedPdf, openApp, refusals, startApp } from './app-harness'
import { fixtureBytes, makePdf, pdfTextByPage } from './helpers'

it.each([firefox, webkit].map((type) => [type.name(), type] as const))('merges and converts in %s', async (_name, type) => {
  const app = await startApp({ engine: true, pages: true, type, headless: !(process.platform === 'linux' && type === firefox) })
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
