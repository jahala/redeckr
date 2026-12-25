/** import-xlsx — what a sheet should look like as paper.
 *
 *  A spreadsheet has no pages of its own. It is a grid, and paper is a
 *  rectangle, and somebody has to decide how one becomes the other. Left to
 *  itself the engine takes the file at its word: a workbook that nobody ever
 *  printed says "portrait", so a twelve-column roster comes out sliced down the
 *  middle with the last columns on a page of their own — the board member reads
 *  half a table. And a workbook that *has* been printed carries the author's
 *  own answer, a declared print area, which is a promise about privacy as much
 *  as layout: the working margin beside the table is not for the pack.
 *
 *  The plan the core makes is held by tests/spreadsheet.spec.ts. This is the
 *  other end: the corpus file dropped into the built app, converted by the real
 *  LibreOffice engine, exported, and read back off the page. A plan the engine
 *  ignores would be an opinion, not a feature. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BrowserContext, Page } from 'playwright'
import {
  addFiles,
  corpusFile,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  type DroppedFile,
  startApp,
  tileCount,
  type ServedApp,
} from './app-harness'
import { corpusBytes, pdfTextByPage, pageSizesOf, withPart } from './helpers'

/** A4, in points: what "wider than A4 portrait" is measured against. Paper is
 *  cut to the millimetre, so a page edge is right to within a point or two. */
const A4_SHORT_EDGE = 595
const A4_LONG_EDGE = 842

function isPaper([width, height]: readonly [number, number], edges: readonly [number, number]): boolean {
  return Math.abs(width - edges[0]) < 3 && Math.abs(height - edges[1]) < 3
}

/** PDF text extraction breaks runs at kerning and line boundaries, so only the
 *  character sequence carries meaning. */
function says(pageText: string, phrase: string): boolean {
  return pageText.replace(/\s+/g, '').includes(phrase.replace(/\s+/g, ''))
}

// The working margin budget.xlsx keeps outside its print area: three columns
// of private commentary and three rows of notes. None of it is the board's.
const OUTSIDE_THE_PRINT_AREA = [
  'Internal owner',
  'Working comment',
  'Fjord Kitchen have not confirmed the Q3 headcount',
  'Verksgata hold expires in October',
  'Working notes — not for the board pack',
  'The salary line has moved to the confidential annex',
  'Sponsor shortfall of 38,000 is not yet disclosed',
]

// What the board is meant to read: the table itself, corner to corner.
const INSIDE_THE_PRINT_AREA = ['Event budget 2026', 'Year to date', 'Venue hire', 'Contingency', 'Total']

describe('through the engine, into the pack', () => {
  let app: ServedApp
  let context: BrowserContext
  let page: Page

  beforeAll(async () => {
    app = await startApp({ engine: true })
  }, 300_000)

  afterAll(async () => {
    await context?.close()
    await app?.stop()
  })

  /** Drop one workbook into the built app and take back the pack it exports. */
  async function packFor(file: DroppedFile, expectedPages: number): Promise<Uint8Array> {
    await context?.close()
    context = await app.browser.newContext()
    page = await openApp(context, app.origin)
    await addFiles(page, [file])
    expect(await refusals(page)).toEqual([])
    expect(await tileCount(page)).toBe(expectedPages)
    return exportedPdf(page)
  }

  it('converts budget.xlsx with its declared print area respected', async () => {
    const pack = await packFor(await corpusFile('budget.xlsx'), 1)
    const sizes = await pageSizesOf(pack)
    const [text] = await pdfTextByPage(pack)

    // The print range is nine rows of one sheet: one upright page, and the
    // sheet's own working margin is nowhere on it.
    expect(sizes).toHaveLength(1)
    expect(sizes[0] === undefined ? null : isPaper(sizes[0], [A4_SHORT_EDGE, A4_LONG_EDGE]),
      `the page is ${sizes[0]?.join(' × ') ?? 'missing'} pt`).toBe(true)
    for (const phrase of INSIDE_THE_PRINT_AREA) {
      expect(says(text ?? '', phrase), `the pack should carry “${phrase}”`).toBe(true)
    }
    for (const phrase of OUTSIDE_THE_PRINT_AREA) {
      expect(says(text ?? '', phrase), `“${phrase}” is outside the print area`).toBe(false)
    }
  }, 300_000)

  it('turns the page for a wide print area without printing past it', async () => {
    // Where both judgments meet. The same workbook, its print range widened to
    // take in the working columns: the paper decision now has to change, and
    // the declaration has to survive the rewrite that changes it. The notes
    // below the range are outside it either way, and stay off the page.
    const widened = await withPart(corpusBytes('budget.xlsx'), 'xl/workbook.xml',
      (xml) => xml.replace('$A$1:$E$9', '$A$1:$H$9'))
    const pack = await packFor(droppedFile('budget.xlsx', widened), 1)
    const sizes = await pageSizesOf(pack)
    const [text] = await pdfTextByPage(pack)

    expect(sizes).toHaveLength(1)
    expect(sizes[0] === undefined ? null : isPaper(sizes[0], [A4_LONG_EDGE, A4_SHORT_EDGE]),
      `the page is ${sizes[0]?.join(' × ') ?? 'missing'} pt`).toBe(true)
    // Inside the widened range, so on the page — the turn is what made room.
    expect(says(text ?? '', 'Fjord Kitchen have not confirmed the Q3 headcount')).toBe(true)
    // Below it, so still not.
    expect(says(text ?? '', 'Working notes — not for the board pack')).toBe(false)
    expect(says(text ?? '', 'The salary line has moved to the confidential annex')).toBe(false)
  }, 300_000)

  it('turns a sheet that never had a page setup to turn', async () => {
    // The archetype the claim is about: a workbook nobody has ever printed
    // carries no <pageSetup> element at all, and portrait is simply what the
    // engine defaults to. There is nothing to rewrite here — the page setup has
    // to be written, in the one place the schema allows it.
    const unprinted = await withPart(corpusBytes('roster.xlsx'), 'xl/worksheets/sheet1.xml',
      (xml) => xml.replace(/<pageSetup[^>]*\/>/, ''))
    const pack = await packFor(droppedFile('roster.xlsx', unprinted), 1)
    const sizes = await pageSizesOf(pack)
    const [text] = await pdfTextByPage(pack)

    expect(sizes).toHaveLength(1)
    expect(sizes[0] === undefined ? null : isPaper(sizes[0], [A4_LONG_EDGE, A4_SHORT_EDGE]),
      `the page is ${sizes[0]?.join(' × ') ?? 'missing'} pt`).toBe(true)
    expect(says(text ?? '', 'Two runs an hour until the last session')).toBe(true)
  }, 300_000)

  it('lands a sheet wider than A4 portrait in landscape, not clipped', async () => {
    const pack = await packFor(await corpusFile('roster.xlsx'), 1)
    const sizes = await pageSizesOf(pack)
    const pages = await pdfTextByPage(pack)

    expect(sizes).toHaveLength(1)
    expect(sizes[0] === undefined ? null : isPaper(sizes[0], [A4_LONG_EDGE, A4_SHORT_EDGE]),
      `the page is ${sizes[0]?.join(' × ') ?? 'missing'} pt`).toBe(true)

    // Not clipped: the far edge of the sheet is on the page, and on the *same*
    // page as the near edge — a horizontal split would carry it off alone.
    for (const phrase of [
      'Name', 'Role', 'Call time', 'Starts', 'Radio', 'Contact', 'Meal', 'Transport', 'Standing notes',
      'Ingrid Halvorsen', 'Two runs an hour until the last session',
    ]) {
      expect(says(pages[0] ?? '', phrase), `“${phrase}” should be on the page`).toBe(true)
    }
  }, 300_000)
})
