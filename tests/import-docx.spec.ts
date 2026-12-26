/** A Word file becomes pages in the stream.
 *
 *  The conversion itself belongs to the engine and is measured there; what is
 *  measured here is the Word-shaped end of it — that a .docx handed to the app
 *  through its own file picker comes back as page tiles a reader can see, and
 *  that there are as many of them as the document paginates to.
 *
 *  Both tests drive the built app in Chromium, because "lands in the stream" is
 *  a claim about the app, not about a PDF sitting in a buffer: the tiles are
 *  drawn by pdf.js from the converted bytes, so a tile with ink on it is proof
 *  the whole path ran — pick file, recognize Word, fetch the engine, convert,
 *  parse, paginate, draw.
 *
 *  The first two are not told how many pages to expect. The page count is the thing
 *  under test in the second one, so it comes from the document itself:
 *  docProps/app.xml records the count the authoring application laid the
 *  document out to, which is what it printed to on the desktop it came from. */
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import {
  addFiles,
  corpusFile,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  tileCount,
  type DroppedFile,
  startApp,
  type ServedApp,
} from './app-harness'
import { declaredPageCount } from '../scripts/ooxml.mjs'
import { chaptersOf, corpusBytes, withPart } from './helpers'

/** A page rendered from a converted document has ink on it; how much depends
 *  on the document, but a page carrying a heading and two paragraphs covers
 *  far more than a thousandth of the sheet. Below that the thumbnail is blank
 *  and the tile is a promise the app did not keep. */
const MINIMUM_INK = 0.001

const corpusDir = fileURLToPath(new URL('corpus', import.meta.url))

/** Every Word document in the corpus — discovered, so a document added to the
 *  corpus is covered without this file being edited. Word's owner files
 *  (`~$name.docx`, dropped beside anything it opens) are not documents. */
function wordDocuments(): string[] {
  return readdirSync(corpusDir)
    .filter((name) => name.endsWith('.docx') && !name.startsWith('~$'))
    .sort()
}

interface Thumbnail {
  /** Fraction of the thumbnail's pixels that are darker than paper. */
  readonly ink: number
  /** A cheap fingerprint of the drawn pixels — two pages of one document
   *  differ, the same page drawn twice does not. */
  readonly fingerprint: number
}

/** The page count the document itself records, or a failure naming what is
 *  missing: without it there is nothing to hold the conversion to. */
function printedPagesOf(file: DroppedFile): number {
  const declared = declaredPageCount(file.buffer)
  if (declared === null) {
    expect.fail(`${file.name} records no page count — docProps/app.xml is where the`
      + ' application that laid the document out writes one')
  }
  return declared
}

/** What the stream is actually showing: one entry per tile, in order. */
async function streamTiles(page: Page): Promise<Array<{ ordinal: string; label: string }>> {
  return page.$$eval('#page-grid .tile', (tiles) =>
    tiles.map((tile) => ({
      ordinal: tile.querySelector('.tile-ordinal')?.textContent ?? '',
      label: tile.querySelector('.tile-label')?.textContent ?? '',
    })))
}

/** Read the drawn thumbnails out of the page. Thumbnails are rendered after
 *  the tile appears, so this waits for every tile to have one first. */
async function thumbnails(page: Page): Promise<Thumbnail[]> {
  await page.waitForFunction(() => {
    const tiles = document.querySelectorAll('#page-grid .tile')
    return tiles.length > 0
      && [...tiles].every((tile) => tile.querySelector('.thumb-box canvas') !== null)
  }, null, { timeout: 60_000 })

  return page.$$eval('#page-grid .tile .thumb-box canvas', (canvases) =>
    canvases.map((element) => {
      const canvas = element as HTMLCanvasElement
      const context = canvas.getContext('2d')
      if (context === null) throw new Error('thumbnail canvas has no 2d context')
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
      let inked = 0
      let fingerprint = 0
      for (let i = 0; i < data.length; i += 4) {
        const alpha = (data[i + 3] ?? 0) / 255
        const darkest = Math.min(data[i] ?? 255, data[i + 1] ?? 255, data[i + 2] ?? 255)
        // Composite over white: an unpainted pixel is paper, not ink.
        const luminance = alpha * darkest + (1 - alpha) * 255
        if (luminance < 224) inked += 1
        fingerprint = (fingerprint * 31 + Math.round(luminance)) | 0
      }
      return { ink: inked / (data.length / 4), fingerprint }
    }))
}

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 300_000)

afterAll(async () => {
  await app?.stop()
})

it('turns the corpus memo into pages in the stream, drawn and in order', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin)
  const memo = await corpusFile('memo.docx')

  await addFiles(page, [memo])
  expect(await refusals(page)).toEqual([])

  const tiles = await streamTiles(page)
  expect(tiles.length, 'a converted Word document should land as pages').toBeGreaterThan(0)
  // The stream numbers its tiles from one and names each by the page it came
  // from, so a Word document reads there exactly as a PDF does.
  expect(tiles.map((tile) => tile.ordinal)).toEqual(tiles.map((_, index) => String(index + 1)))
  expect(tiles.map((tile) => tile.label))
    .toEqual(tiles.map((_, index) => `${memo.name}${index + 1}/${tiles.length}`))

  const drawn = await thumbnails(page)
  expect(drawn.length).toBe(tiles.length)
  for (const [index, thumbnail] of drawn.entries()) {
    expect(thumbnail.ink, `page ${index + 1} of ${memo.name} came out blank`)
      .toBeGreaterThan(MINIMUM_INK)
  }
  // Distinct pages, not one page repeated: the memo's second page is authored
  // after a page break and looks nothing like its first.
  expect(new Set(drawn.map((thumbnail) => thumbnail.fingerprint)).size).toBe(drawn.length)

  await context.close()
}, 300_000)

it('lands every Word document in the corpus within a page of its printed count', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin)

  const landed: Array<{ document: string; declared: number; pages: number }> = []
  for (const name of wordDocuments()) {
    const file = await corpusFile(name)
    const declared = printedPagesOf(file)

    const before = await tileCount(page)
    await addFiles(page, [file])
    expect(await refusals(page)).toEqual([])
    landed.push({ document: name, declared, pages: await tileCount(page) - before })
  }

  expect(landed.length, 'the corpus should hold Word documents to convert').toBeGreaterThan(0)
  // ±1: pagination is a layout decision, and two engines laying out the same
  // document may break a final line differently. A second page appearing from
  // nowhere, or a page vanishing, is not that.
  const adrift = landed.filter((result) => Math.abs(result.pages - result.declared) > 1)
  expect(
    adrift,
    'these documents landed further than one page from their printed count:\n'
    + landed.map((r) => `  ${r.document}\tdeclared ${r.declared}\tlanded ${r.pages}`).join('\n'),
  ).toEqual([])

  await context.close()
}, 300_000)

it('makes the headings bookmarks, and slides beside them none', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin)
  // People press Enter after a heading, and leave an empty one behind.
  const memo = await withPart(corpusBytes('memo.docx'), 'word/document.xml', (xml) => (
    xml.replace('<w:body>', '<w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr></w:p>')))

  await addFiles(page, [await corpusFile('agenda.pptx'), droppedFile('memo.docx', memo)])
  expect(await refusals(page)).toEqual([])
  const slides = await page.locator('.tile-label', { hasText: 'agenda.pptx' }).count()

  expect(await chaptersOf(await exportedPdf(page))).toEqual([
    ['Internal memo: Q3 venue move', slides, ['What changes', slides], ['Session schedule', slides]],
    ['Second page: logistics detail', slides + 1],
  ])
  await context.close()
}, 300_000)
