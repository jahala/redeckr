/** What the page says and shows in each of its states: the first screen, files
 *  being read, a PDF being made, the PDF that is ready, and a file that was not
 *  added. The drawings are judged by eye. What they stand for is held here. */
import type { BrowserContext, Page } from 'playwright'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, exportedPdf, openApp, settled, startApp, tileCount, type ServedApp } from './app-harness'
import { fixtureBytes, makePdf, pageSizesOf } from './helpers'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

async function open(context?: BrowserContext): Promise<Page> {
  const page = await openApp(context ?? await app.browser.newContext({ serviceWorkers: 'block' }), app.origin)
  page.setDefaultTimeout(5_000)
  return page
}

const pages = (count: number) => makePdf(Array.from({ length: count }, (_, at) => [301 + at, 400] as const))

/** What a part of the screen says, as somebody who looks at it reads it. */
const words = async (page: Page, part: string) => (await page.locator(part).innerText()).replace(/\s+/g, ' ').trim()

/** Write down what `#busy` says and how full its band is, every time it changes. */
async function watchProgress(page: Page): Promise<() => Promise<Array<{ says: string; share: number | null }>>> {
  await page.evaluate(() => {
    const busy = document.getElementById('busy') as HTMLElement
    const seen: Array<{ says: string; share: number | null }> = []
    Object.assign(window, { seen })
    new MutationObserver(() => {
      if (busy.hidden) return
      const width = busy.style.getPropertyValue('--share')
      seen.push({ says: busy.innerText.replace(/\s+/g, ' ').trim(), share: width === '' ? null : Number.parseFloat(width) })
    }).observe(busy, { childList: true, characterData: true, subtree: true, attributes: true })
  })
  return () => page.evaluate(() => (window as unknown as { seen: Array<{ says: string; share: number | null }> }).seen)
}

it('is called reDeckr, and starts with one thing to do', async () => {
  const page = await open()
  expect(await page.title()).toBe('reDeckr: many files in, one PDF out')
  expect(await page.textContent('h1')).toBe('reDeckr')
  expect(await words(page, '.say')).toBe('Make one PDF out of many files.'
    + ' Add PDFs, photos, Word, Excel and PowerPoint files.'
    + ' Put the pages in order, turn or remove them, and save everything as one PDF.')
  expect(await words(page, '#strip')).toBe('Add files or drop them anywhere on this page Your files are not uploaded. They stay private, on this device.')
  expect(await page.locator('button:visible').count()).toBe(1)
})

it('shows how it works under the first screen, until there are pages', async () => {
  const page = await open()
  expect(await page.locator('#steps h3').allInnerTexts())
    .toEqual(['1. Add your files', '2. Put the pages in order', '3. Save one PDF'])
  expect(await page.locator('#steps svg:visible').count()).toBe(3)
  await addFiles(page, [droppedFile('one.pdf', await pages(1))])
  expect(await page.isVisible('#steps')).toBe(false)
})

it.each([[1440, 900], [1280, 720], [820, 1180], [390, 844]])(
  'has its button and the top of the pictures in a window of %i by %i', async (width, height) => {
    const page = await open(await app.browser.newContext({ serviceWorkers: 'block', viewport: { width, height } }))
    const button = await page.locator('#start').boundingBox()
    const steps = await page.locator('#steps').boundingBox()
    expect(button!.y + button!.height).toBeLessThanOrEqual(height)
    expect(steps!.y, 'there is more below').toBeLessThan(height - 40)
  })

it('says what it is at the foot of both screens, with ways to reach its maker', async () => {
  const page = await open()
  const links = () => page.$$eval('footer a', (all) => all.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('target')]))
  const expected = [
    ['GitHub', 'https://github.com/jahala/redeckr', '_blank'],
    ['Report a problem', 'https://github.com/jahala/redeckr/issues', '_blank'],
    ['Buy me a coffee', 'https://buymeacoffee.com/jahala', '_blank'],
    ['Licences', 'licences.html', '_blank'],
  ]
  expect(await words(page, '#about')).toBe('reDeckr is free and open source.')
  expect(await links()).toEqual(expected)
  await addFiles(page, [droppedFile('one.pdf', await pages(1))])
  expect(await page.isVisible('#about')).toBe(true)
  expect(await links()).toEqual(expected)
})

it('has a board with its two buttons at the top and a count at the bottom', async () => {
  const page = await open()
  await addFiles(page, [droppedFile('report.pdf', await pages(2)), droppedFile('logo.png', fixtureBytes('logo.png'))])
  expect(await page.locator('.act button:visible').allTextContents()).toEqual(['Add files', 'Export PDF'])
  expect(await page.textContent('#status')).toBe('3 pages from 2 files')
  expect(await page.isVisible('a[href="licences.html"]')).toBe(true)
  const under = await page.$$eval('.tile', (tiles) => tiles.map((tile) => ({
    name: tile.querySelector('.tile-name')?.textContent,
    page: tile.querySelector('.tile-page')?.textContent ?? null,
    row: [...tile.querySelectorAll('.tile-tools > *')].map((part) => part.textContent || part.classList[0]),
    says: tile.getAttribute('aria-label'),
  })))
  expect(under).toEqual([
    { name: 'report.pdf', page: '1/2', row: ['earlier', '1', 'later', 'rotate', 'delete'], says: 'Page 1 of 3: report.pdf, page 1 of 2' },
    { name: 'report.pdf', page: '2/2', row: ['earlier', '2', 'later', 'rotate', 'delete'], says: 'Page 2 of 3: report.pdf, page 2 of 2' },
    { name: 'logo.png', page: null, row: ['earlier', '3', 'later', 'rotate', 'delete'], says: 'Page 3 of 3: logo.png' },
  ])
})

it('says which file it is reading, out of how many, in words and with the band', async () => {
  const page = await open()
  const seen = await watchProgress(page)
  await addFiles(page, [droppedFile('one.pdf', await pages(1)), droppedFile('two.pdf', await pages(1))])
  expect(await seen()).toEqual(expect.arrayContaining([
    { says: 'Reading one.pdf 1 of 2 files', share: 0 },
    { says: 'Reading two.pdf 2 of 2 files', share: 50 },
  ]))
})

it('stays on the first screen until there is a page to show', async () => {
  const page = await open()
  let answer = (): void => {}
  const held = new Promise<void>((resolve) => { answer = resolve })
  await page.route('**/engine/engine.json', async (route) => { await held; await route.continue() })
  const asked = page.waitForRequest('**/engine/engine.json')
  await page.setInputFiles('#file-input', [await corpusFile('memo.docx')])
  await asked
  expect(await page.isVisible('#first')).toBe(true)
  expect(await page.isVisible('#start'), 'the band says how far it is').toBe(false)
  expect(await page.locator('#busy').innerText()).toContain('Converting memo.docx')
  answer()
  await settled(page)
  // This copy has no converter, so nothing was added.
  expect(await page.isVisible('#first')).toBe(true)
  expect(await page.isVisible('#errors')).toBe(true)
  await page.click('#errors .dismiss')
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('start')
})

it('says how many pages it has put together, then that the PDF is saved', async () => {
  const page = await open()
  await addFiles(page, [droppedFile('two.pdf', await pages(2)), droppedFile('three.pdf', await pages(3))])
  expect(await page.isVisible('#saved')).toBe(false)
  const seen = await watchProgress(page)
  await exportedPdf(page)
  await settled(page)
  expect(await seen()).toEqual(expect.arrayContaining([
    { says: 'Making one PDF of 5 pages 0 of 5', share: 0 },
    { says: 'Making one PDF of 5 pages 2 of 5', share: 40 },
    { says: 'Making one PDF of 5 pages 5 of 5', share: 100 },
  ]))
  expect(await page.locator('#saved').innerText()).toBe('Saved as one PDF with 5 pages.')
  expect(await page.textContent('#live')).toContain('Saved')
  // A refusal is not lost behind it: that file is still not in the PDF.
  await addFiles(page, [droppedFile('locked.pdf', fixtureBytes('encrypted.pdf'))])
  await exportedPdf(page)
  await settled(page)
  expect(await page.isVisible('#saved')).toBe(true)
  expect(await page.isVisible('#errors')).toBe(true)
  // It is about the pages as they were, so it goes when they change.
  await page.locator('.rotate').first().click()
  expect(await page.isVisible('#saved')).toBe(false)
})

it('gives every file it could not add a line of its own, with the name first', async () => {
  const page = await open()
  await addFiles(page, [
    droppedFile('locked.pdf', fixtureBytes('encrypted.pdf')),
    droppedFile('good.pdf', await pages(1)),
    { name: 'notes.pages', mimeType: 'application/octet-stream', buffer: Buffer.from('something else') },
  ])
  expect(await page.textContent('#errors h2')).toBe('2 files were not added')
  expect(await page.$$eval('#errors li', (lines) => lines.map((line) => [line.querySelector('b')?.textContent, line.textContent])))
    .toEqual([
      ['locked.pdf', 'locked.pdf has a password. Unlock it first, then add it again.'],
      ['notes.pages', 'notes.pages is a kind of file this app cannot read. Save it as a PDF, and add that.'],
    ])
  await addFiles(page, [droppedFile('locked.pdf', fixtureBytes('encrypted.pdf'))])
  expect(await page.textContent('#errors h2')).toBe('1 file was not added')
})

it('says how to go on while a page is held with the keyboard', async () => {
  const page = await open()
  await addFiles(page, [droppedFile('five.pdf', await pages(5))])
  expect(await page.isVisible('#held')).toBe(false)
  await page.locator('.tile').first().focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  expect(await page.textContent('#held')).toBe('Page 2 is held. Arrow keys move it, Enter lets go, Escape puts it back.')
  await page.keyboard.press('Escape')
  expect(await page.isVisible('#held')).toBe(false)
})

it('takes a page dropped in the space between two others', async () => {
  const page = await open()
  await addFiles(page, [droppedFile('three.pdf', await pages(3))])
  const second = await page.locator('.tile').nth(1).boundingBox()
  const grid = await page.locator('#page-grid').boundingBox()
  if (second === null || grid === null) throw new Error('the board is not on screen')
  await page.locator('.tile').first().dragTo(page.locator('#page-grid'), {
    targetPosition: { x: second.x + second.width - grid.x + 12, y: second.height / 2 },
  })
  expect((await pageSizesOf(await exportedPdf(page))).map(([width]) => width)).toEqual([302, 301, 303])
})

it('says so when it has no picture of a page', async () => {
  const context = await app.browser.newContext({ serviceWorkers: 'block' })
  await context.route('**/lazy/**', (route) => route.abort())
  const page = await open(context)
  await addFiles(page, [droppedFile('one.pdf', await pages(1))])
  await page.waitForFunction(() => document.querySelector('.thumb-box.failed') !== null)
  expect(await page.textContent('.thumb-box')).toBe('No picture of this page. It will still be in the PDF.')
})

it('says what letting go does while files are over the page', async () => {
  const page = await open()
  await addFiles(page, [droppedFile('one.pdf', await pages(1))])
  const transfer = await page.evaluateHandle(() => {
    const carried = new DataTransfer()
    carried.items.add(new File(['x'], 'x.pdf'))
    return carried
  })
  const said = () => page.evaluate(() => getComputedStyle(document.body, '::after').content)
  expect(await said()).toBe('none')
  await page.dispatchEvent('#board', 'dragover', { dataTransfer: transfer })
  expect(await said()).toBe('"Let go, and the files are added"')
  expect(await tileCount(page)).toBe(1)
})

it('says that a part of the app is missing, and does not blame the file', async () => {
  const context = await app.browser.newContext({ serviceWorkers: 'block' })
  const page = await open(context)
  await context.route('**/assets/**', (route) => route.abort())
  await addFiles(page, [droppedFile('one.pdf', await pages(1))])
  expect(await page.textContent('#errors li')).toBe('one.pdf could not be added.'
    + ' A part of the app could not be downloaded. Check your connection, then try again.')
})
