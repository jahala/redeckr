/** What a sheet should look like as paper.
 *
 *  A spreadsheet has no pages in it. It is an unbounded grid, and the file's
 *  page setup is whatever was last true for whoever last printed it — which,
 *  for most workbooks that reach a board pack, is nobody. The engine takes that
 *  setup at its word, so a wide table on a default-portrait sheet comes out cut
 *  down its middle with the last columns exiled to a page of their own. That is
 *  the one judgment call this module makes: measure what will actually be
 *  printed, and if it will not fit the page upright, turn the page.
 *
 *  Width is the whole question. Height costs nothing — a long sheet is simply
 *  more pages, and a reader can turn pages. It is the horizontal split that
 *  destroys a table, because the two halves of a row never meet again.
 *
 *  What gets measured is the author's print area when the file declares one,
 *  and only then the cells in use. A print area is the author saying which
 *  rectangle is the document; on a budget it is usually also the line between
 *  the figures and the working notes beside them, so measuring past it would
 *  both misjudge the paper and print what was never meant to leave the office.
 *
 *  The rewrite is deliberately small: orientation, a fit-to-width flag when even
 *  the turned page is too narrow, and — only on a sheet that names no paper at
 *  all — the paper this measured it against, because a file that says nothing
 *  gets whatever paper the converter's locale prefers, and a page measured for
 *  A4 that prints on Letter is measured for nothing. Nothing else about the
 *  workbook is touched, and one that already fits is handed on as it came. */
import { deflatedEntry, inflate, readZipEntries, writeZip, type ZipEntry } from './zip'

/** The plan for one sheet: what was measured, against what, and what changed. */
export type SheetPaper = {
  readonly name: string
  /** Which rectangle was measured — the author's answer, or the cells in use. */
  readonly measured: 'print area' | 'used cells'
  /** How wide that rectangle prints, and how wide the paper can print, in
   *  points. Both are after any scale the author asked for. */
  readonly contentWidth: number
  readonly printableWidth: number
  readonly orientation: 'portrait' | 'landscape'
  /** True when this turned the page — the sheet arrived portrait and too wide. */
  readonly turned: boolean
  /** True when the sheet is scaled down to one page wide, because even the
   *  turned page cannot hold it. Without this the columns are split, not shrunk. */
  readonly scaledToFit: boolean
}

export type FittedSpreadsheet = {
  /** The workbook to hand the converter. The reader's own bytes, unless a
   *  sheet needed turning — an unread package and one that already fits are
   *  the same answer: pass it on. */
  readonly bytes: Uint8Array
  /** One entry per sheet measured, in workbook order; empty when the file is
   *  not a spreadsheet package this can read. */
  readonly sheets: readonly SheetPaper[]
}

const WORKBOOK_PART = 'xl/workbook.xml'
const WORKBOOK_RELS = 'xl/_rels/workbook.xml.rels'
const PRINT_AREA_NAME = '_xlnm.Print_Area'

/** Paper by the code a worksheet declares, in points, portrait. These are the
 *  papers a document pack is printed on; a sheet asking for anything else is
 *  measured against A4, which is what the app assumes when the file is silent. */
const A4_CODE = 9
const A4: readonly [number, number] = [595.28, 841.89]
const PAPER_BY_CODE = new Map<number, readonly [number, number]>([
  [1, [612, 792]],          // US Letter
  [3, [792, 1224]],         // US Tabloid
  [5, [612, 1008]],         // US Legal
  [8, [841.89, 1190.55]],   // A3
  [A4_CODE, A4],
  [11, [419.53, 595.28]],   // A5
])

const POINTS_PER_INCH = 72
/** Side margins, in inches, for a sheet that declares none. Excel defaults to
 *  0.7 in and LibreOffice to 2 cm, and which of them a silent file gets is the
 *  converter's business, not the file's — so the wider is assumed. Guessing
 *  wide costs a sheet at the boundary a scale it did not quite need; guessing
 *  narrow costs it a column, on a second page. (Paper is handled the other way
 *  round, by writing the choice into the sheet: a page size can be stated in
 *  one attribute, where margins would mean inventing the vertical ones too.) */
const DEFAULT_SIDE_MARGIN = 0.7874

/** A column's width is counted in characters of the workbook's normal font,
 *  converted through the width of that font's widest digit — 7 px for the
 *  default 11 pt face at 96 dpi, which is the number Excel itself uses. */
const MAX_DIGIT_WIDTH = 7
const POINTS_PER_PIXEL = 72 / 96
const DEFAULT_COLUMN_WIDTH = 8.43

/** Elements that the worksheet schema puts after `pageSetup`; a `pageSetup`
 *  this has to add goes before the first of them that the part already has. */
const AFTER_PAGE_SETUP = [
  'headerFooter', 'rowBreaks', 'colBreaks', 'customProperties', 'cellWatches',
  'ignoredErrors', 'smartTags', 'drawing', 'drawingHF', 'picture', 'oleObjects',
  'controls', 'webPublishItems', 'tableParts', 'extLst',
]

// ── Reading XML ─────────────────────────────────────────────────────────────
// Worksheet parts are machine-written and shallow in the places this looks, so
// the reads below are exact about what they match and give up rather than
// guess. Nothing here parses a document tree; nothing here needs to.

/** The first `<name …>` start tag in a part, attributes and all. */
function startTag(xml: string, name: string): string | null {
  return new RegExp(`<${name}(?:\\s[^>]*)?/?>`).exec(xml)?.[0] ?? null
}

function attribute(tag: string, name: string): string | null {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null
}

function numericAttribute(tag: string | null, name: string): number | null {
  if (tag === null) return null
  const text = attribute(tag, name)
  if (text === null) return null
  const value = Number.parseFloat(text)
  return Number.isFinite(value) ? value : null
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
}

function unescapeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (whole, name: string) => ENTITIES[name] ?? whole)
}

/** A1-style column letters to a 1-based index: A is 1, AA is 27. */
function columnIndex(letters: string): number {
  let index = 0
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64)
  return index
}

// ── Measuring a sheet ───────────────────────────────────────────────────────

type ColumnBand = {
  readonly first: number
  readonly last: number
  readonly width: number
}

/** The `<col>` bands of a sheet. A hidden column prints as nothing, so it is
 *  recorded as no width rather than skipped — the columns beyond it still have
 *  to be measured. */
function columnBands(xml: string): readonly ColumnBand[] {
  const bands: ColumnBand[] = []
  for (const [tag] of xml.matchAll(/<col\s[^>]*\/?>/g)) {
    const first = numericAttribute(tag, 'min')
    const last = numericAttribute(tag, 'max')
    const width = numericAttribute(tag, 'width')
    if (first === null || last === null) continue
    const hidden = attribute(tag, 'hidden')
    bands.push({
      first,
      last,
      width: hidden === '1' || hidden === 'true' ? 0 : width ?? DEFAULT_COLUMN_WIDTH,
    })
  }
  return bands
}

function widthOfColumn(bands: readonly ColumnBand[], index: number, fallback: number): number {
  const band = bands.find((candidate) => index >= candidate.first && index <= candidate.last)
  return band === undefined ? fallback : band.width
}

/** Characters of column width to points on paper, by Excel's own rounding. */
function columnPoints(characters: number): number {
  if (characters <= 0) return 0
  const pixels = Math.trunc(
    ((256 * characters + Math.trunc(128 / MAX_DIGIT_WIDTH)) / 256) * MAX_DIGIT_WIDTH,
  )
  return pixels * POINTS_PER_PIXEL
}

/** The rightmost column holding a cell. The `<dimension>` element claims the
 *  same thing, but it is a hint the writing application maintains and is
 *  routinely stale, so the cells are asked directly. */
function lastUsedColumn(xml: string): number {
  let last = 0
  for (const match of xml.matchAll(/<c\s[^>]*?\br="([A-Z]+)\d+"/g)) {
    last = Math.max(last, columnIndex(match[1] as string))
  }
  return last
}

type ColumnSpan = { readonly first: number; readonly last: number }

/** The columns a print area covers. A print area may be several ranges and may
 *  address whole columns (`$A:$E`); what matters for paper is how far right the
 *  widest of them reaches. A range naming whole rows has no columns to read, so
 *  it comes back as null and the sheet is measured by its cells — which is the
 *  same answer, since whole rows are the whole width. */
function printAreaColumns(definition: string): ColumnSpan | null {
  let first = Infinity
  let last = 0
  for (const range of definition.split(',')) {
    const cells = range.slice(range.lastIndexOf('!') + 1).split(':')
    const columns = cells.map((cell) => /^\$?([A-Z]+)/.exec(cell.trim())?.[1])
    if (columns.some((column) => column === undefined)) return null
    const indexes = (columns as string[]).map(columnIndex)
    first = Math.min(first, ...indexes)
    last = Math.max(last, ...indexes)
  }
  return last === 0 ? null : { first, last }
}

type Measured = {
  readonly paper: readonly [number, number]
  /** Whether the sheet named that paper, or was measured against the default. */
  readonly paperDeclared: boolean
  readonly sideMargins: number
  readonly contentWidth: number
  readonly measured: 'print area' | 'used cells'
  readonly orientation: 'portrait' | 'landscape'
  /** Whether the author has already asked for the sheet to be fitted to a
   *  page width — if so, the width is theirs to scale, not ours. */
  readonly fittedByAuthor: boolean
}

/** How wide this sheet prints, on what paper, as the file stands. Null when
 *  the sheet holds nothing to print. */
function measure(xml: string, printArea: string | null): Measured | null {
  const pageSetup = startTag(xml, 'pageSetup')
  const margins = startTag(xml, 'pageMargins')
  const format = startTag(xml, 'sheetFormatPr')
  const paperCode = numericAttribute(pageSetup, 'paperSize')
  const paper = (paperCode === null ? undefined : PAPER_BY_CODE.get(paperCode)) ?? A4
  const sideMargins = ((numericAttribute(margins, 'left') ?? DEFAULT_SIDE_MARGIN)
    + (numericAttribute(margins, 'right') ?? DEFAULT_SIDE_MARGIN)) * POINTS_PER_INCH

  // Empty columns at the right edge of a print area cost no paper — a range of
  // `$A:$XFD` is a whole-sheet print area, not a sheet 16 384 columns wide — so
  // the declared span is read no further than the cells reach.
  const used = lastUsedColumn(xml)
  const span = printArea === null ? null : printAreaColumns(printArea)
  const columns = span === null
    ? { first: 1, last: used }
    : { first: span.first, last: Math.min(span.last, Math.max(used, span.first)) }
  if (columns.last === 0) return null

  const bands = columnBands(xml)
  const fallback = numericAttribute(format, 'defaultColWidth') ?? DEFAULT_COLUMN_WIDTH
  let width = 0
  for (let column = columns.first; column <= columns.last; column += 1) {
    width += columnPoints(widthOfColumn(bands, column, fallback))
  }

  // A scale the author set shrinks what has to fit; a fit-to-width flag means
  // they have already handed the decision to the printer.
  const fitToPage = attribute(startTag(xml, 'pageSetUpPr') ?? '', 'fitToPage')
  const fittedByAuthor = (fitToPage === '1' || fitToPage === 'true')
    && (numericAttribute(pageSetup, 'fitToWidth') ?? 1) >= 1
  const scale = fittedByAuthor ? 100 : numericAttribute(pageSetup, 'scale') ?? 100

  return {
    paper,
    paperDeclared: paperCode !== null && PAPER_BY_CODE.has(paperCode),
    sideMargins,
    contentWidth: width * (scale / 100),
    measured: span === null ? 'used cells' : 'print area',
    orientation: attribute(pageSetup ?? '', 'orientation') === 'landscape' ? 'landscape' : 'portrait',
    fittedByAuthor,
  }
}

// ── Rewriting a sheet ───────────────────────────────────────────────────────

function withAttribute(tag: string, name: string, value: string): string {
  const existing = new RegExp(`(\\s${name}=")[^"]*(")`)
  if (existing.test(tag)) return tag.replace(existing, `$1${value}$2`)
  return tag.replace(/\s*\/?>$/, (close) => ` ${name}="${value}"${close.trimStart()}`)
}

function withoutAttribute(tag: string, name: string): string {
  return tag.replace(new RegExp(`\\s${name}="[^"]*"`), '')
}

/** Where a `pageSetup` element has to go when the sheet has none: after the
 *  margins if they are there, otherwise before whatever the schema puts after
 *  it, otherwise last. */
function insertPageSetup(xml: string, element: string): string {
  const margins = startTag(xml, 'pageMargins')
  if (margins !== null) return xml.replace(margins, `${margins}${element}`)
  for (const name of AFTER_PAGE_SETUP) {
    const following = startTag(xml, name)
    if (following !== null) return xml.replace(following, `${element}${following}`)
  }
  return xml.replace('</worksheet>', `${element}</worksheet>`)
}

/** `sheetPr` is the worksheet's first child and holds the fit-to-page flag;
 *  the flag is meaningless in `pageSetup` without it. */
function withFitToPage(xml: string): string {
  const sheetPr = startTag(xml, 'sheetPr')
  if (sheetPr === null) {
    const worksheet = startTag(xml, 'worksheet')
    if (worksheet === null) return xml
    return xml.replace(worksheet, `${worksheet}<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`)
  }
  if (sheetPr.endsWith('/>')) {
    return xml.replace(sheetPr, `${sheetPr.slice(0, -2)}><pageSetUpPr fitToPage="1"/></sheetPr>`)
  }
  const pageSetUpPr = startTag(xml, 'pageSetUpPr')
  if (pageSetUpPr === null) {
    // Last child, after any tab colour and outline properties — the schema
    // fixes that order, and Excel refuses a file that breaks it.
    return xml.replace('</sheetPr>', '<pageSetUpPr fitToPage="1"/></sheetPr>')
  }
  return xml.replace(pageSetUpPr, withAttribute(pageSetUpPr, 'fitToPage', '1'))
}

/** The sheet, told to print sideways — and, when it is wider than that, to
 *  shrink to the width of one page rather than spill onto a second. A sheet
 *  that names no paper is also told which paper this decision was taken on. */
function turned(xml: string, scaleToFit: boolean, declarePaper: boolean): string {
  const existing = startTag(xml, 'pageSetup')
  let pageSetup = withAttribute(existing ?? '<pageSetup/>', 'orientation', 'landscape')
  if (declarePaper) pageSetup = withAttribute(pageSetup, 'paperSize', String(A4_CODE))
  if (scaleToFit) {
    pageSetup = withAttribute(pageSetup, 'fitToWidth', '1')
    pageSetup = withAttribute(pageSetup, 'fitToHeight', '0')
    // A percentage scale and a fit are alternatives; keeping both leaves the
    // file saying two things at once.
    pageSetup = withoutAttribute(pageSetup, 'scale')
  }
  const rewritten = existing === null
    ? insertPageSetup(xml, pageSetup)
    : xml.replace(existing, pageSetup)
  return scaleToFit ? withFitToPage(rewritten) : rewritten
}

// ── The workbook ────────────────────────────────────────────────────────────

/** Worksheet part paths in workbook order, resolved through the relationships
 *  — the conventional sheet1.xml, sheet2.xml naming is a habit of Excel's, not
 *  a rule, and a workbook saved elsewhere may name its parts anything. */
function worksheetPaths(workbook: string, rels: string): readonly (string | null)[] {
  const targets = new Map<string, string>()
  for (const [tag] of rels.matchAll(/<Relationship\s[^>]*\/?>/g)) {
    const id = attribute(tag, 'Id')
    const target = attribute(tag, 'Target')
    if (id === null || target === null) continue
    if (attribute(tag, 'Type')?.endsWith('/worksheet') !== true) continue
    targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`)
  }
  return [...workbook.matchAll(/<sheet\s[^>]*\/?>/g)]
    .map(([tag]) => targets.get(relationshipId(tag) ?? '') ?? null)
}

/** The relationship id a `<sheet>` points at. The prefix is whatever the part
 *  bound the relationships namespace to — `r:` by convention, not by rule. */
function relationshipId(tag: string): string | null {
  return /\s(?:[A-Za-z_][\w.-]*:)?id="([^"]*)"/.exec(tag)?.[1] ?? null
}

function sheetNames(workbook: string): readonly string[] {
  return [...workbook.matchAll(/<sheet\s[^>]*\/?>/g)]
    .map(([tag], index) => unescapeXml(attribute(tag, 'name') ?? `Sheet${index + 1}`))
}

/** Print areas by sheet index. A print area is a built-in defined name scoped
 *  to its sheet, which is what `localSheetId` says. */
function printAreas(workbook: string): ReadonlyMap<number, string> {
  const areas = new Map<number, string>()
  for (const match of workbook.matchAll(/<definedName\s([^>]*)>([^<]*)<\/definedName>/g)) {
    const tag = `<definedName ${match[1] as string}>`
    if (attribute(tag, 'name') !== PRINT_AREA_NAME) continue
    const sheet = numericAttribute(tag, 'localSheetId')
    if (sheet === null) continue
    areas.set(sheet, unescapeXml(match[2] as string))
  }
  return areas
}

async function textOf(entries: readonly ZipEntry[], path: string): Promise<string | null> {
  const entry = entries.find((candidate) => candidate.name === path)
  if (entry === undefined) return null
  const bytes = await inflate(entry)
  return bytes === null ? null : new TextDecoder().decode(bytes)
}

/**
 * Decide how each sheet of a workbook should meet the paper, and hand back the
 * workbook to convert. Never throws and never rejects a file: a package this
 * cannot read is a package it has nothing to say about, and the reader's own
 * bytes go to the engine exactly as they arrived.
 */
export async function fitSpreadsheetToPaper(bytes: Uint8Array): Promise<FittedSpreadsheet> {
  const entries = await readZipEntries(bytes)
  if (entries === null) return { bytes, sheets: [] }

  const workbook = await textOf(entries, WORKBOOK_PART)
  if (workbook === null) return { bytes, sheets: [] }
  const paths = worksheetPaths(workbook, await textOf(entries, WORKBOOK_RELS) ?? '')
  const names = sheetNames(workbook)
  const areas = printAreas(workbook)

  const sheets: SheetPaper[] = []
  const rewritten = new Map<string, string>()

  for (const [index, path] of paths.entries()) {
    if (path === null) continue
    const xml = await textOf(entries, path)
    if (xml === null) continue
    const sheet = measure(xml, areas.get(index) ?? null)
    if (sheet === null) continue

    const portraitWidth = sheet.paper[0] - sheet.sideMargins
    const landscapeWidth = sheet.paper[1] - sheet.sideMargins
    const fitsAsIs = sheet.contentWidth
      <= (sheet.orientation === 'landscape' ? landscapeWidth : portraitWidth)

    const orientation = fitsAsIs ? sheet.orientation : 'landscape'
    const printableWidth = orientation === 'landscape' ? landscapeWidth : portraitWidth
    const scaledToFit = !fitsAsIs && sheet.contentWidth > landscapeWidth
    sheets.push({
      name: names[index] ?? path,
      measured: sheet.measured,
      contentWidth: sheet.contentWidth,
      printableWidth,
      orientation,
      turned: !fitsAsIs && sheet.orientation === 'portrait',
      scaledToFit,
    })
    if (fitsAsIs) continue
    const updated = turned(xml, scaledToFit && !sheet.fittedByAuthor, !sheet.paperDeclared)
    // A sheet the author had already turned and already fitted needs nothing
    // said to it, and its package is left alone rather than re-compressed.
    if (updated !== xml) rewritten.set(path, updated)
  }

  if (rewritten.size === 0) return { bytes, sheets }

  const encoder = new TextEncoder()
  const parts = await Promise.all(entries.map(async (entry) => {
    const replacement = rewritten.get(entry.name)
    return replacement === undefined ? entry : deflatedEntry(entry.name, encoder.encode(replacement))
  }))
  return { bytes: writeZip(parts), sheets }
}
