/** A browser that cannot run the converter, because it has no WebGL.
 *
 *  LibreOffice draws with it, from a worker, and stops while it starts without
 *  it. The person must read that, and not that their connection is bad, before
 *  83 MB are downloaded for nothing. */
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, isEngineAsset, openApp, refusals, startApp, tileCount } from './app-harness'
import { makePdf } from './helpers'

it('says what is missing, and downloads nothing', async () => {
  const app = await startApp({ engine: false })
  const browser = await chromium.launch({ args: ['--disable-gpu', '--disable-software-rasterizer'] })
  try {
    const page = await openApp(await browser.newContext(), app.origin)
    await addFiles(page, [await corpusFile('memo.docx'), droppedFile('one.pdf', await makePdf([[300, 400]]))])
    expect(await refusals(page)).toEqual([
      'memo.docx could not be converted, because the office converter needs WebGL, and this browser has it'
        + ' switched off or does not offer it. Try another browser, or save the file as a PDF in the program'
        + ' it was made with, and add that.',
    ])
    expect(app.served().filter(isEngineAsset)).toEqual([])
    expect(await tileCount(page), 'the PDF beside it').toBe(1)
  } finally {
    await browser.close()
    await app.stop()
  }
})
