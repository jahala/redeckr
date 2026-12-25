// Generate the ten-file conversion corpus in tests/corpus/.
//
// The corpus exists to be converted, not to be read: every document carries
// layout that a lossy converter would visibly break — styled headings, real
// list numbering, bordered and shaded tables, an explicit page break, a
// two-column section, a header and a page-number field, frozen panes, merged
// cells and number formats, positioned and filled slide shapes. What
// docs/fidelity-rubric.md asks a judge to look for is exactly what is authored
// here.
//
// The packages are written by hand so the fixtures stay both auditable and
// reproducible. A binary blob of unknown provenance cannot be reviewed, and a
// malformed one silently degrades the conversion it is supposed to measure:
// the corpus this replaces omitted word/_rels/document.xml.rels, and
// LibreOffice then dropped the styles and the page break, making a faithful
// conversion look broken.
//
// Run: node scripts/make-corpus.mjs
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writePackage } from './ooxml.mjs'

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'corpus')

// ── Package plumbing shared by all three formats ────────────────────────────

const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** @param {string | number} text */
function esc(text) {
  return String(text)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** `entries` are `[id, relationship-type-suffix, target]`.
 *  @param {string[][]} entries */
function rels(entries) {
  return `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + entries.map(([id, type, target]) =>
      `<Relationship Id="${id}" Type="${REL_NS}/${type}" Target="${target}"/>`).join('')
    + '</Relationships>'
}

/** `overrides` are `[part, content type]`.
 *  @param {string[][]} overrides */
function contentTypes(overrides) {
  return `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + overrides.map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join('')
    + '</Types>'
}

// ── WordprocessingML ────────────────────────────────────────────────────────

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

/**
 * @typedef {object} RunOptions
 * @property {boolean} [bold]
 * @property {boolean} [italic]
 * @property {boolean} [underline]
 * @property {string} [color] RRGGBB
 * @property {number} [size] half-points
 */

/**
 * @typedef {object} ParagraphLayout
 * @property {string} [style]
 * @property {number} [numId]
 * @property {number} [level]
 * @property {boolean} [breakBefore]
 * @property {number} [indent]
 * @property {string | undefined} [align]
 */

/** @param {string | number} text @param {RunOptions} opts */
function run(text, opts = {}) {
  const props = [
    opts.bold === true ? '<w:b/>' : '',
    opts.italic === true ? '<w:i/>' : '',
    opts.underline === true ? '<w:u w:val="single"/>' : '',
    opts.color === undefined ? '' : `<w:color w:val="${opts.color}"/>`,
    opts.size === undefined ? '' : `<w:sz w:val="${opts.size}"/>`,
  ].join('')
  return `<w:r>${props === '' ? '' : `<w:rPr>${props}</w:rPr>`}`
    + `<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`
}

/**
 * A paragraph. `content` is either plain text or a string of pre-built runs.
 * opts carry the properties the rubric judges: style, list membership,
 * alignment, indent, and an explicit page break before.
 * @param {string} content
 * @param {RunOptions & ParagraphLayout} opts
 */
function para(content, opts = {}) {
  const body = content.startsWith('<w:r') ? content : run(content, opts)
  const props = [
    opts.style === undefined ? '' : `<w:pStyle w:val="${opts.style}"/>`,
    opts.numId === undefined ? ''
      : `<w:numPr><w:ilvl w:val="${opts.level ?? 0}"/><w:numId w:val="${opts.numId}"/></w:numPr>`,
    opts.breakBefore === true ? '<w:pageBreakBefore/>' : '',
    opts.indent === undefined ? '' : `<w:ind w:left="${opts.indent}"/>`,
    opts.align === undefined ? '' : `<w:jc w:val="${opts.align}"/>`,
  ].join('')
  return `<w:p>${props === '' ? '' : `<w:pPr>${props}</w:pPr>`}${body}</w:p>`
}

/**
 * A bordered table; `rows[0]` is a repeating header row, bold and shaded.
 * Numeric cells are right-aligned. Borders, shading and column widths are the
 * first things a text-only conversion loses.
 * @param {(string | number)[][]} rows
 * @param {number[]} widths
 */
function table(rows, widths) {
  const borders = '<w:tblBorders>'
    + ['top', 'bottom', 'left', 'right', 'insideH', 'insideV']
      .map((side) => `<w:${side} w:val="single" w:sz="6" w:color="8A857B"/>`).join('')
    + '</w:tblBorders>'
  const body = rows.map((cells, rowIndex) => {
    const isHeader = rowIndex === 0
    const tr = cells.map((value, columnIndex) => {
      const shading = isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="E8E5DE"/>' : ''
      const align = typeof value === 'number' ? 'right' : undefined
      return `<w:tc><w:tcPr><w:tcW w:w="${widths[columnIndex] ?? 2400}" w:type="dxa"/>${shading}</w:tcPr>`
        + para(run(value, { bold: isHeader }), { align })
        + '</w:tc>'
    }).join('')
    return `<w:tr>${isHeader ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tr}</w:tr>`
  }).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}</w:tblPr>${body}</w:tbl>`
}

const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'

const DOCX_STYLES = `${DECL}<w:styles ${W_NS}>`
  + '<w:docDefaults><w:rPrDefault><w:rPr>'
  + '<w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif"/><w:sz w:val="22"/>'
  + '</w:rPr></w:rPrDefault>'
  + '<w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>'
  + '<w:pPr><w:spacing w:after="240"/><w:jc w:val="center"/></w:pPr>'
  + '<w:rPr><w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/><w:b/><w:sz w:val="52"/>'
  + '<w:color w:val="2F6F4F"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>'
  + '<w:pPr><w:keepNext/><w:spacing w:before="280" w:after="140"/><w:outlineLvl w:val="0"/></w:pPr>'
  + '<w:rPr><w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/><w:b/><w:sz w:val="32"/>'
  + '<w:color w:val="2F6F4F"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>'
  + '<w:pPr><w:keepNext/><w:spacing w:before="220" w:after="110"/><w:outlineLvl w:val="1"/></w:pPr>'
  + '<w:rPr><w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/><w:b/><w:sz w:val="26"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/>'
  + '<w:pPr><w:spacing w:before="160" w:after="160"/><w:ind w:left="720" w:right="720"/></w:pPr>'
  + '<w:rPr><w:i/><w:color w:val="55504A"/></w:rPr></w:style>'
  + '</w:styles>'

// numId 1 is a bullet list, numId 2 a decimal list — real numbering, so a
// converter that flattens lists into plain paragraphs shows up immediately.
const DOCX_NUMBERING = `${DECL}<w:numbering ${W_NS}>`
  + '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>'
  + '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/>'
  + '<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>'
  + '<w:rPr><w:rFonts w:ascii="OpenSymbol" w:hAnsi="OpenSymbol"/></w:rPr></w:lvl>'
  + '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="–"/>'
  + '<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
  + '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>'
  + '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/>'
  + '<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
  + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
  + '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>'
  + '</w:numbering>'

/** A4 portrait, 2 cm margins. `columns > 1` splits the body into columns. */
function sectPr({ columns = 1, hasHeader = false, hasFooter = false } = {}) {
  return '<w:sectPr>'
    + (hasHeader ? '<w:headerReference w:type="default" r:id="rIdHdr"/>' : '')
    + (hasFooter ? '<w:footerReference w:type="default" r:id="rIdFtr"/>' : '')
    + '<w:pgSz w:w="11906" w:h="16838"/>'
    + '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709"/>'
    + (columns > 1 ? `<w:cols w:num="${columns}" w:space="425" w:equalWidth="1"/>` : '<w:cols w:space="425"/>')
    + '</w:sectPr>'
}

/** A mid-document section break, so the column count changes partway down.
 *  @param {Parameters<typeof sectPr>[0]} options */
function sectionBreak(options) {
  return `<w:p><w:pPr>${sectPr(options)}</w:pPr></w:p>`
}

/** PAGE and NUMPAGES fields — a converter that drops fields leaves them blank. */
function pageNumberFooter() {
  const field = (/** @type {string} */ instruction) =>
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
    + `<w:r><w:instrText xml:space="preserve"> ${instruction} </w:instrText></w:r>`
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r>'
    + '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  return `${DECL}<w:ftr ${W_NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>`
    + '<w:r><w:t xml:space="preserve">Page </w:t></w:r>' + field('PAGE')
    + '<w:r><w:t xml:space="preserve"> of </w:t></w:r>' + field('NUMPAGES')
    + '</w:p></w:ftr>'
}

/** @param {string} text */
function runningHeader(text) {
  return `${DECL}<w:hdr ${W_NS}><w:p><w:pPr><w:jc w:val="right"/></w:pPr>`
    + run(text, { italic: true, color: '55504A' })
    + '</w:p></w:hdr>'
}

const EXTENDED_PROPS_NS = 'xmlns="http://schemas.openxmlformats.org/officeDocument/2006/'
  + 'extended-properties"'

/**
 * docProps/app.xml — where a word processor records what its own layout came
 * to. Word writes this part on every save, so it is the one page count a
 * document carries that was not produced by the converter under test:
 * tests/import-docx.spec.ts holds the conversion to within a page of it.
 *
 * `printedPages` is therefore a measurement, not an intention. Each one was
 * read out of Microsoft Word 16.112 on macOS by
 * `osascript scripts/word-page-count.applescript tests/corpus/<name>` — rerun
 * that after changing a document's body, or the number stops being true.
 * @param {number} printedPages
 */
function extendedProperties(printedPages) {
  return `${DECL}<Properties ${EXTENDED_PROPS_NS}>`
    + `<Application>Microsoft Office Word</Application><Pages>${printedPages}</Pages>`
    + '</Properties>'
}

/**
 * @param {object} parts
 * @param {string} parts.body
 * @param {number} parts.printedPages
 * @param {string} [parts.headerText]
 * @param {boolean} [parts.footer]
 * @param {number} [parts.columns]
 */
function docx({ body, printedPages, headerText, footer = false, columns = 1 }) {
  if (!Number.isInteger(printedPages)) {
    throw new Error('docx() needs printedPages — measure it with scripts/word-page-count.applescript')
  }
  const hasHeader = headerText !== undefined
  const document = `${DECL}<w:document ${W_NS}><w:body>${body}`
    + sectPr({ columns, hasHeader, hasFooter: footer })
    + '</w:body></w:document>'
  const documentRels = [
    ['rIdStyles', 'styles', 'styles.xml'],
    ['rIdNum', 'numbering', 'numbering.xml'],
    ...(hasHeader ? [['rIdHdr', 'header', 'header1.xml']] : []),
    ...(footer ? [['rIdFtr', 'footer', 'footer1.xml']] : []),
  ]
  const wordml = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  return writePackage([
    ['[Content_Types].xml', contentTypes([
      ['/docProps/app.xml',
        'application/vnd.openxmlformats-officedocument.extended-properties+xml'],
      ['/word/document.xml', `${wordml}.document.main+xml`],
      ['/word/styles.xml', `${wordml}.styles+xml`],
      ['/word/numbering.xml', `${wordml}.numbering+xml`],
      ...(hasHeader ? [['/word/header1.xml', `${wordml}.header+xml`]] : []),
      ...(footer ? [['/word/footer1.xml', `${wordml}.footer+xml`]] : []),
    ])],
    ['_rels/.rels', rels([
      ['rId1', 'officeDocument', 'word/document.xml'],
      ['rId2', 'extended-properties', 'docProps/app.xml'],
    ])],
    ['docProps/app.xml', extendedProperties(printedPages)],
    ['word/document.xml', document],
    ['word/_rels/document.xml.rels', rels(documentRels)],
    ['word/styles.xml', DOCX_STYLES],
    ['word/numbering.xml', DOCX_NUMBERING],
    ...(headerText === undefined ? [] : [['word/header1.xml', runningHeader(headerText)]]),
    ...(footer ? [['word/footer1.xml', pageNumberFooter()]] : []),
  ])
}

// ── SpreadsheetML ───────────────────────────────────────────────────────────

const S_NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

// Cell-format indexes into XLSX_STYLES' cellXfs.
const PLAIN = 0
const HEADER = 1
const THOUSANDS = 2
const TOTAL = 3
const TITLE = 4
const PERCENT = 5
const DATE = 6

const XLSX_STYLES = `${DECL}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
  + '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0"/>'
  + '<numFmt numFmtId="165" formatCode="0.0%"/>'
  + '<numFmt numFmtId="166" formatCode="YYYY-MM-DD"/></numFmts>'
  + '<fonts count="4">'
  + '<font><sz val="11"/><name val="Liberation Sans"/></font>'
  + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Liberation Sans"/></font>'
  + '<font><b/><sz val="11"/><name val="Liberation Sans"/></font>'
  + '<font><b/><sz val="16"/><color rgb="FF2F6F4F"/><name val="Liberation Sans"/></font>'
  + '</fonts>'
  + '<fills count="4">'
  + '<fill><patternFill patternType="none"/></fill>'
  + '<fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FF2F6F4F"/><bgColor indexed="64"/></patternFill></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFE8E5DE"/><bgColor indexed="64"/></patternFill></fill>'
  + '</fills>'
  + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
  + '<border><left/><right/><top style="thin"><color rgb="FF8A857B"/></top>'
  + '<bottom style="double"><color rgb="FF8A857B"/></bottom><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="7">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"'
  + ' applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1"'
  + ' applyFont="1" applyFill="1" applyBorder="1"/>'
  + '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">'
  + '<alignment horizontal="center"/></xf>'
  + '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '</cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>'

const COLUMNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

/** @typedef {string | number | null | { formula: string, value: number }} CellValue */

/**
 * One cell. A string becomes an inline string, a number a numeric cell, and
 * `{ formula, value }` a real formula with its cached result — so a converter
 * that ignores formulas shows an empty total rather than a wrong one.
 * @param {string} reference
 * @param {CellValue} value
 * @param {number} style
 */
function cell(reference, value, style) {
  const s = style === PLAIN ? '' : ` s="${style}"`
  if (value === null || value === '') return `<c r="${reference}"${s}/>`
  if (typeof value === 'object') {
    return `<c r="${reference}"${s}><f>${esc(value.formula)}</f><v>${value.value}</v></c>`
  }
  if (typeof value === 'number') return `<c r="${reference}"${s}><v>${value}</v></c>`
  return `<c r="${reference}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`
}

/**
 * A worksheet. `rows` is an array of arrays; each entry is a bare value or
 * `[value, format]`. opts carry the sheet-level layout: column widths, a
 * frozen header, merged ranges, orientation.
 * @param {(CellValue | [CellValue, number])[][]} rows
 * @param {object} opts
 * @param {number[]} opts.widths
 * @param {string[]} opts.merges
 * @param {Record<number, number>} [opts.rowHeights]
 * @param {number} [opts.freezeAt]
 * @param {boolean} [opts.landscape]
 */
function sheet(rows, opts) {
  const widths = '<cols>'
    + opts.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')
    + '</cols>'
  const pane = opts.freezeAt === undefined ? '' :
    `<pane ySplit="${opts.freezeAt}" topLeftCell="A${opts.freezeAt + 1}" activePane="bottomLeft" state="frozen"/>`
    + `<selection pane="bottomLeft" activeCell="A${opts.freezeAt + 1}" sqref="A${opts.freezeAt + 1}"/>`
  const body = rows.map((cells, rowIndex) => {
    const height = opts.rowHeights?.[rowIndex]
    const attrs = height === undefined ? '' : ` ht="${height}" customHeight="1"`
    const inner = cells.map((entry, columnIndex) => {
      const [value, style] = Array.isArray(entry) ? entry : [entry, PLAIN]
      return cell(`${COLUMNS[columnIndex]}${rowIndex + 1}`, value, style)
    }).join('')
    return `<row r="${rowIndex + 1}"${attrs}>${inner}</row>`
  }).join('')
  const merges =
    `<mergeCells count="${opts.merges.length}">`
    + opts.merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('') + '</mergeCells>'
  const lastColumn = COLUMNS[Math.max(...rows.map((row) => row.length)) - 1]
  return `${DECL}<worksheet ${S_NS}>`
    + `<dimension ref="A1:${lastColumn}${rows.length}"/>`
    + `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>`
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + widths
    + `<sheetData>${body}</sheetData>`
    + merges
    + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
    + `<pageSetup orientation="${opts.landscape === true ? 'landscape' : 'portrait'}" paperSize="9"/>`
    + '</worksheet>'
}

/**
 * A workbook. Each sheet is `{ name, xml }`, optionally with `printArea` — the
 * range the author wants on paper, declared the way Excel declares it: a
 * built-in defined name scoped to the sheet. Everything outside it is working
 * material, and a conversion that prints it has not respected the file.
 * @param {{ name: string, xml: string, printArea?: string }[]} sheets
 */
function xlsx(sheets) {
  const spreadsheetml = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  const printAreas = sheets
    .map((s, i) => (s.printArea === undefined ? ''
      : `<definedName name="_xlnm.Print_Area" localSheetId="${i}">`
        + `'${esc(s.name)}'!${s.printArea}</definedName>`))
    .join('')
  const workbook = `${DECL}<workbook ${S_NS}><sheets>`
    + sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
    + '</sheets>'
    + (printAreas === '' ? '' : `<definedNames>${printAreas}</definedNames>`)
    + '</workbook>'
  return writePackage([
    ['[Content_Types].xml', contentTypes([
      ['/xl/workbook.xml', `${spreadsheetml}.sheet.main+xml`],
      ...sheets.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, `${spreadsheetml}.worksheet+xml`]),
      ['/xl/styles.xml', `${spreadsheetml}.styles+xml`],
    ])],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', workbook],
    ['xl/_rels/workbook.xml.rels', rels([
      ...sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]),
      [`rId${sheets.length + 1}`, 'styles', 'styles.xml'],
    ])],
    ['xl/styles.xml', XLSX_STYLES],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, s.xml]),
  ])
}

// ── PresentationML ──────────────────────────────────────────────────────────

const P_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  + ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const CLR_MAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2"'
  + ' accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6"'
  + ' hlink="hlink" folHlink="folHlink"'

const PPTX_THEME = `${DECL}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="corpus">`
  + '<a:themeElements><a:clrScheme name="corpus">'
  + '<a:dk1><a:srgbClr val="1C1B19"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>'
  + '<a:dk2><a:srgbClr val="2F6F4F"/></a:dk2><a:lt2><a:srgbClr val="F3F1EC"/></a:lt2>'
  + '<a:accent1><a:srgbClr val="2F6F4F"/></a:accent1><a:accent2><a:srgbClr val="B9B5AB"/></a:accent2>'
  + '<a:accent3><a:srgbClr val="8A857B"/></a:accent3><a:accent4><a:srgbClr val="C25A32"/></a:accent4>'
  + '<a:accent5><a:srgbClr val="55504A"/></a:accent5><a:accent6><a:srgbClr val="E8E5DE"/></a:accent6>'
  + '<a:hlink><a:srgbClr val="2F6F4F"/></a:hlink><a:folHlink><a:srgbClr val="8A857B"/></a:folHlink>'
  + '</a:clrScheme><a:fontScheme name="corpus">'
  + '<a:majorFont><a:latin typeface="Liberation Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>'
  + '<a:minorFont><a:latin typeface="Liberation Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>'
  + '</a:fontScheme><a:fmtScheme name="corpus">'
  + '<a:fillStyleLst>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>'
  + '<a:lnStyleLst>'
  + '<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'
  + '<a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'
  + '<a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>'
  + '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle>'
  + '<a:effectStyle><a:effectLst/></a:effectStyle>'
  + '<a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>'
  + '<a:bgFillStyleLst>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>'
  + '</a:fmtScheme></a:themeElements></a:theme>'

/** EMU per centimetre — slide geometry is authored in centimetres. */
const CM = 360000

/** @typedef {RunOptions & { text: string, bullet?: boolean, align?: string }} SlideParagraph */

/**
 * A positioned shape carrying text. Position, size, fill and outline are the
 * whole point: a converter that reflows slides into a text list loses all of
 * them at once.
 * @param {number} id
 * @param {string} name
 * @param {[number, number, number, number]} box x, y, width, height in centimetres
 * @param {SlideParagraph[]} paragraphs `size` is in hundredths of a point here
 * @param {{ fill?: string, outline?: string }} opts
 */
function shape(id, name, box, paragraphs, opts = {}) {
  const [x, y, w, h] = box
  const fill = opts.fill === undefined ? '<a:noFill/>'
    : `<a:solidFill><a:srgbClr val="${opts.fill}"/></a:solidFill>`
  const outline = opts.outline === undefined ? ''
    : `<a:ln w="19050"><a:solidFill><a:srgbClr val="${opts.outline}"/></a:solidFill></a:ln>`
  const body = paragraphs.map((p) => {
    const bullet = p.bullet === true
      ? '<a:buFont typeface="OpenSymbol"/><a:buChar char="•"/>'
      : '<a:buNone/>'
    const indent = p.bullet === true ? ' marL="342900" indent="-342900"' : ''
    const align = p.align === undefined ? '' : ` algn="${p.align}"`
    return `<a:p><a:pPr${indent}${align}>${bullet}</a:pPr><a:r>`
      + `<a:rPr lang="en-US" sz="${p.size ?? 1800}"${p.bold === true ? ' b="1"' : ''}`
      + `${p.italic === true ? ' i="1"' : ''}>`
      + `<a:solidFill><a:srgbClr val="${p.color ?? '1C1B19'}"/></a:solidFill></a:rPr>`
      + `<a:t>${esc(p.text)}</a:t></a:r></a:p>`
  }).join('')
  return '<p:sp>'
    + `<p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${Math.round(x * CM)}" y="${Math.round(y * CM)}"/>`
    + `<a:ext cx="${Math.round(w * CM)}" cy="${Math.round(h * CM)}"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}${outline}</p:spPr>`
    + '<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720"/>'
    + `<a:lstStyle/>${body}</p:txBody></p:sp>`
}

/** @param {string[]} shapes */
function slide(shapes) {
  return `${DECL}<p:sld ${P_NS}><p:cSld><p:spTree>`
    + '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
    + shapes.join('')
    + `</p:spTree></p:cSld><p:clrMapOvr><a:overrideClrMapping ${CLR_MAP}/></p:clrMapOvr></p:sld>`
}

/** @param {string[]} slides */
function pptx(slides) {
  const presentationml = 'application/vnd.openxmlformats-officedocument.presentationml'
  const presentation = `${DECL}<p:presentation ${P_NS}>`
    + '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
    + '<p:sldIdLst>'
    + slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')
    + '</p:sldIdLst>'
    + '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'
  const master = `${DECL}<p:sldMaster ${P_NS}><p:cSld>`
    + '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="lt1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'
    + '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
    + '<p:grpSpPr/></p:spTree>'
    + `</p:cSld><p:clrMap ${CLR_MAP}/>`
    + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'
  const layout = `${DECL}<p:sldLayout ${P_NS} type="blank"><p:cSld><p:spTree>`
    + '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
    + `</p:spTree></p:cSld><p:clrMapOvr><a:overrideClrMapping ${CLR_MAP}/></p:clrMapOvr></p:sldLayout>`
  return writePackage([
    ['[Content_Types].xml', contentTypes([
      ['/ppt/presentation.xml', `${presentationml}.presentation.main+xml`],
      ['/ppt/slideMasters/slideMaster1.xml', `${presentationml}.slideMaster+xml`],
      ['/ppt/slideLayouts/slideLayout1.xml', `${presentationml}.slideLayout+xml`],
      ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
      ...slides.map((_, i) => [`/ppt/slides/slide${i + 1}.xml`, `${presentationml}.slide+xml`]),
    ])],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
    ['ppt/presentation.xml', presentation],
    ['ppt/_rels/presentation.xml.rels', rels([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ...slides.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`]),
    ])],
    ['ppt/slideMasters/slideMaster1.xml', master],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([
      ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['rId2', 'theme', '../theme/theme1.xml'],
    ])],
    ['ppt/slideLayouts/slideLayout1.xml', layout],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([
      ['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml'],
    ])],
    ['ppt/theme/theme1.xml', PPTX_THEME],
    ...slides.map((xml, i) => [`ppt/slides/slide${i + 1}.xml`, xml]),
    ...slides.map((_, i) => [`ppt/slides/_rels/slide${i + 1}.xml.rels`,
      rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']])]),
  ])
}

// ── The ten documents ───────────────────────────────────────────────────────

/** @type {Record<string, Buffer>} */
const corpus = {}

// letter.docx — a business letter: right-aligned date, address block, a
// justified body, a signature. Alignment and indentation are the whole test.
corpus['letter.docx'] = docx({
  printedPages: 1,
  body: [
    para('Verksgata 3, 5003 Bergen', { align: 'right' }),
    para('19 August 2026', { align: 'right' }),
    para('Bergen Events Cooperative', { indent: 0 }),
    para('Attn: Venue Bookings', { indent: 0 }),
    para('Dear colleagues,'),
    para('We are writing to confirm the booking of the old printworks for the Q3 '
      + 'all-hands on 24 September 2026, from 08:00 until 18:00, including the loft '
      + 'and the freight lift. The deposit was transferred this morning under the '
      + 'reference given in your quotation.', { align: 'both' }),
    para('Two points need confirming before we publish the schedule to staff. First, '
      + 'the sound check needs the main floor cleared from 08:30. Second, the shuttle '
      + 'bay must stay free for the depot minibus, which runs on a twenty-minute loop '
      + 'throughout the day.', { align: 'both' }),
    para('We are grateful for the flexibility your team showed while the survey was '
      + 'still open, and we look forward to working with you again.', { align: 'both' }),
    para('Yours sincerely,'),
    para(''),
    para(run('Ingrid Halvorsen', { bold: true })),
    para(run('Operations, Bergen Events Cooperative', { italic: true, color: '55504A' })),
  ].join(''),
})

// memo.docx — headings, a bullet list, a bordered table, and an explicit page
// break with real content after it. tests/convert.spec.ts holds the two pages.
corpus['memo.docx'] = docx({
  printedPages: 2,
  headerText: 'Internal — Bergen Events Cooperative',
  footer: true,
  body: [
    para('Internal memo: Q3 venue move', { style: 'Heading1' }),
    para('From the operations desk, 14 August 2026. Distribution: all staff.',
      { style: 'Quote' }),
    para('The Q3 all-hands moves from the riverside hall to the old printworks. The '
      + 'decision follows the survey most of you answered: capacity, acoustics and '
      + 'step-free access all scored higher at the printworks. This memo covers what '
      + 'changes for you and what stays the same.', { align: 'both' }),
    para('What changes', { style: 'Heading2' }),
    para('Doors open 08:30, not 09:00 — the printworks needs a longer sound check.',
      { numId: 1 }),
    para('Parking is street-only; the shuttle from the depot runs every twenty minutes.',
      { numId: 1 }),
    para('The depot minibus stops at the north arch, not the freight bay.',
      { numId: 1, level: 1 }),
    para('Catering moves indoors; dietary choices carry over unchanged.', { numId: 1 }),
    para('Session schedule', { style: 'Heading2' }),
    table([
      ['Time', 'Session', 'Room'],
      ['09:00', 'Opening and numbers', 'Main floor'],
      ['10:30', 'Product deep dive', 'Loft'],
      ['13:00', 'Workshops, three tracks', 'Loft and annexe'],
      ['16:00', 'Closing', 'Main floor'],
    ], [1800, 4200, 2600]),
    PAGE_BREAK,
    para('Second page: logistics detail', { style: 'Heading1' }),
    para('Keep this page for the day itself. The printworks entrance is on the north '
      + 'side, under the brick arch. Badges are printed on arrival; bring nothing but '
      + 'yourself. Lost-and-found sits by the freight lift.', { align: 'both' }),
    para('If you are presenting, load your deck onto the shared drive by Wednesday '
      + 'evening. The house system takes PDF only — export before you upload, and '
      + 'check your fonts survived. A rehearsal slot can be booked with the events '
      + 'team until Thursday noon.', { align: 'both' }),
  ].join(''),
})

// notes.docx — inline formatting and a numbered list against a block quote.
corpus['notes.docx'] = docx({
  printedPages: 1,
  body: [
    para('Survey notes', { style: 'Title' }),
    para('Four site visits, July 2026. Raw notes, lightly tidied — the costed version '
      + 'lives in the structural report.'),
    para('What the surveyor said', { style: 'Heading2' }),
    para('The loft joists carry the assembly load only after sistering. Everything '
      + 'else on the main floor is sound.', { style: 'Quote' }),
    para('Order of work', { style: 'Heading2' }),
    para('Wire-brush and prime the cast-iron columns.', { numId: 2 }),
    para('Sister the two damaged loft bays.', { numId: 2 }),
    para('Service the freight lift and recertify it.', { numId: 2 }),
    para('Reinstate the north arch lighting.', { numId: 2 }),
    para('Emphasis check', { style: 'Heading2' }),
    para(
      run('Bold ', { bold: true })
      + run('italic ', { italic: true })
      + run('underlined ', { underline: true })
      + run('coloured ', { color: 'C25A32' })
      + run('and larger ', { size: 32 })
      + run('all in one paragraph, so a converter that flattens runs shows it here.'),
    ),
  ].join(''),
})

// report.docx — a title page, a two-column section, a shaded table and a
// page-number footer. The column break is the hardest thing on the list.
corpus['report.docx'] = docx({
  printedPages: 4,
  headerText: 'Printworks conversion — structural findings',
  footer: true,
  body: [
    para('Printworks conversion', { style: 'Title' }),
    para('Structural findings and costed recommendation', { style: 'Quote', align: 'center' }),
    para('Commissioned survey of the former printworks at Verksgata 3, carried out '
      + 'over four site visits in July 2026.', { align: 'both' }),
    sectionBreak({ columns: 1 }),
    para('Load-bearing structure', { style: 'Heading1' }),
    para('The cast-iron columns on the main floor carry comfortably three times the '
      + 'assembly load required for events. Corrosion is superficial; wire-brushing '
      + 'and a zinc primer suffice. The timber joists of the loft, however, show '
      + 'historic insect damage in two bays and need sistering before the loft can '
      + 'take an audience.', { align: 'both' }),
    para('Moisture and envelope', { style: 'Heading1' }),
    para('Rising damp is confined to the north wall below one metre. The roof lights '
      + 'leak at two junctions. Neither is structural, but both need closing before '
      + 'the winter season, and the north wall will want a breathable render rather '
      + 'than a cement one.', { align: 'both' }),
    sectionBreak({ columns: 2 }),
    para('Costed recommendation', { style: 'Heading1' }),
    table([
      ['Item', 'Estimate'],
      ['Column preparation and priming', '14 000'],
      ['Loft joist sistering, two bays', '38 500'],
      ['Freight lift service and certificate', '22 000'],
      ['Roof light junctions', '9 400'],
      ['North wall render', '17 600'],
      ['Total', '101 500'],
    ], [5600, 2800]),
    PAGE_BREAK,
    para('Appendix: method', { style: 'Heading1' }),
    para('Visual inspection throughout, supplemented by resistance drilling in the '
      + 'loft bays and a calcium-carbide moisture test on the north wall. Load figures '
      + 'are derived from the original 1911 mill drawings, cross-checked against '
      + 'section measurements taken on site.', { align: 'both' }),
  ].join(''),
})

// budget.xlsx — a frozen shaded header, currency formats, a formula total row,
// and the thing every real budget carries: a working margin. Columns F–H hold
// the owner's private commentary and rows 11–13 the notes that are not the
// board's business, so the sheet declares A1:E9 as its print area. The working
// margin is deliberately wider than the table — a converter that measures the
// used range instead of the print range would both print the private columns
// and turn the page sideways to fit them.
corpus['budget.xlsx'] = xlsx([{
  name: 'Q1–Q3',
  printArea: '$A$1:$E$9',
  xml: sheet([
    [['Event budget 2026', TITLE]],
    [],
    [['Line', HEADER], ['Q1', HEADER], ['Q2', HEADER], ['Q3', HEADER], ['Year to date', HEADER],
      ['Internal owner', HEADER], ['Confidence', HEADER], ['Working comment', HEADER]],
    ['Venue hire', [42000, THOUSANDS], [42000, THOUSANDS], [61000, THOUSANDS],
      [{ formula: 'SUM(B4:D4)', value: 145000 }, THOUSANDS],
      'Ingrid Halvorsen', 'firm', 'Verksgata hold expires in October — renegotiate before this goes out'],
    ['Catering', [18000, THOUSANDS], [21500, THOUSANDS], [24000, THOUSANDS],
      [{ formula: 'SUM(B5:D5)', value: 63500 }, THOUSANDS],
      'Nora Bakken', 'soft', 'Fjord Kitchen have not confirmed the Q3 headcount'],
    ['Travel', [9500, THOUSANDS], [12200, THOUSANDS], [15800, THOUSANDS],
      [{ formula: 'SUM(B6:D6)', value: 37500 }, THOUSANDS],
      'Jonas Wold', 'firm', 'Two shuttle drivers are still unbooked for the Friday'],
    ['Production', [31000, THOUSANDS], [28000, THOUSANDS], [44000, THOUSANDS],
      [{ formula: 'SUM(B7:D7)', value: 103000 }, THOUSANDS],
      'Tomas Ek', 'soft', 'Rigging quote is last season’s figure, carried forward'],
    ['Contingency', [10000, THOUSANDS], [10000, THOUSANDS], [12000, THOUSANDS],
      [{ formula: 'SUM(B8:D8)', value: 32000 }, THOUSANDS],
      'Léa Fournier', 'firm', 'Covers the roof survey only if the September inspection fails'],
    [['Total', TOTAL],
      [{ formula: 'SUM(B4:B8)', value: 110500 }, TOTAL],
      [{ formula: 'SUM(C4:C8)', value: 113700 }, TOTAL],
      [{ formula: 'SUM(D4:D8)', value: 156800 }, TOTAL],
      [{ formula: 'SUM(E4:E8)', value: 381000 }, TOTAL]],
    [],
    [['Working notes — not for the board pack', TITLE]],
    ['The salary line has moved to the confidential annex'],
    ['Sponsor shortfall of 38,000 is not yet disclosed'],
  ], {
    widths: [24, 12, 12, 12, 16, 22, 14, 52],
    merges: ['A1:E1'],
    rowHeights: { 0: 26 },
    freezeAt: 3,
  }),
}])

// forecast.xlsx — two sheets, percentages, and a landscape print setup.
corpus['forecast.xlsx'] = xlsx([
  {
    name: 'Attendance',
    xml: sheet([
      [['Attendance forecast', TITLE]],
      [['Month', HEADER], ['Registered', HEADER], ['Expected show rate', HEADER],
        ['Seats needed', HEADER]],
      ['September', [420, THOUSANDS], [0.86, PERCENT], [{ formula: 'ROUND(B3*C3,0)', value: 361 }, THOUSANDS]],
      ['October', [365, THOUSANDS], [0.82, PERCENT], [{ formula: 'ROUND(B4*C4,0)', value: 299 }, THOUSANDS]],
      ['November', [512, THOUSANDS], [0.79, PERCENT], [{ formula: 'ROUND(B5*C5,0)', value: 404 }, THOUSANDS]],
      ['December', [288, THOUSANDS], [0.91, PERCENT], [{ formula: 'ROUND(B6*C6,0)', value: 262 }, THOUSANDS]],
      [['Peak', TOTAL], [{ formula: 'MAX(B3:B6)', value: 512 }, TOTAL],
        ['', TOTAL], [{ formula: 'MAX(D3:D6)', value: 404 }, TOTAL]],
    ], { widths: [16, 14, 20, 16], merges: ['A1:D1'], rowHeights: { 0: 26 }, landscape: true }),
  },
  {
    name: 'Assumptions',
    xml: sheet([
      [['Assumptions', TITLE]],
      [['Input', HEADER], ['Value', HEADER], ['Source', HEADER]],
      ['Show rate, historic mean', [0.84, PERCENT], 'Three prior seasons'],
      ['Waiting-list conversion', [0.31, PERCENT], 'Q2 2026 pilot'],
      ['Room capacity, main floor', [520, THOUSANDS], 'Fire certificate'],
      ['Room capacity, loft', [180, THOUSANDS], 'Fire certificate'],
    ], { widths: [30, 12, 26], merges: ['A1:C1'], rowHeights: { 0: 26 } }),
  },
])

// roster.xlsx — text columns, date formats, and a merged banner. Nine columns
// of crew detail: the whole sheet is what gets printed, and at 168 character
// widths it is half again as wide as A4 portrait can hold. Nothing in the file
// says so — the page setup is the default portrait, exactly as a spreadsheet
// arrives when nobody has thought about paper. The banner spans the first five
// columns rather than all nine: a merged range is printed by the page its left
// edge falls on and clipped there, so a banner across the whole width would
// come out cut in half whenever the sheet is split — a property of the split,
// not of the engine, and not what this corpus is here to measure
// (docs/findings/wide-sheets.md).
corpus['roster.xlsx'] = xlsx([{
  name: 'Crew',
  xml: sheet([
    [['Crew roster — printworks, September 2026', TITLE]],
    [],
    [['Name', HEADER], ['Role', HEADER], ['Call time', HEADER], ['Starts', HEADER],
      ['Radio', HEADER], ['Contact', HEADER], ['Meal', HEADER], ['Transport', HEADER],
      ['Standing notes', HEADER]],
    ['Ingrid Halvorsen', 'Event lead', '07:30', [46265, DATE], 'Ch. 1',
      '+47 000 00 010', 'Vegetarian', 'Shuttle A 06:45', 'Holds the venue keys and the fire log'],
    ['Tomas Ek', 'Stage manager', '07:30', [46265, DATE], 'Ch. 1',
      '+47 000 00 011', 'Standard', 'Shuttle A 06:45', 'Runs the get-in from the Verksgata dock'],
    ['Priya Raman', 'Sound', '08:00', [46265, DATE], 'Ch. 2',
      '+47 000 00 012', 'Vegan', 'Own transport', 'Desk handover from the touring engineer'],
    ['Léa Fournier', 'Lighting', '08:00', [46265, DATE], 'Ch. 2',
      '+47 000 00 013', 'Standard', 'Shuttle B 07:15', 'Focus call is before the doors open'],
    ['Samir Haddad', 'Front of house', '09:00', [46265, DATE], 'Ch. 3',
      '+47 000 00 014', 'Halal', 'Shuttle B 07:15', 'Briefs the stewards on the loft bay route'],
    ['Nora Bakken', 'Catering liaison', '10:00', [46265, DATE], 'Ch. 3',
      '+47 000 00 015', 'Standard', 'Own transport', 'Sole contact for the kitchen all weekend'],
    ['Jonas Wold', 'Shuttle driver', '07:00', [46265, DATE], 'Ch. 4',
      '+47 000 00 016', 'Standard', 'Depot pickup', 'Two runs an hour until the last session'],
  ], {
    widths: [24, 20, 12, 14, 10, 18, 14, 22, 34],
    merges: ['A1:E1'],
    rowHeights: { 0: 26 },
    freezeAt: 3,
  }),
}])

// agenda.pptx — one slide, a filled banner and a bulleted body.
corpus['agenda.pptx'] = pptx([
  slide([
    shape(2, 'Banner', [0, 0, 33.87, 3.6], [
      { text: 'Q3 all-hands — agenda', size: 3200, bold: true, color: 'FFFFFF' },
    ], { fill: '2F6F4F' }),
    shape(3, 'Body', [2.2, 4.8, 29.4, 11], [
      { text: '09:00 Opening and numbers', bullet: true, size: 2000 },
      { text: '10:30 Product deep dive', bullet: true, size: 2000 },
      { text: '13:00 Workshops, three tracks', bullet: true, size: 2000 },
      { text: '16:00 Closing, then the floor is yours', bullet: true, size: 2000 },
    ]),
    shape(4, 'Footnote', [2.2, 16.4, 29.4, 1.4], [
      { text: 'Printworks, Verksgata 3 — doors 08:30', italic: true, size: 1400, color: '55504A' },
    ]),
  ]),
])

// deck.pptx — three slides: title, bullets, two-column comparison. One PDF
// page per slide is held by tests/import-pptx.spec.ts.
corpus['deck.pptx'] = pptx([
  slide([
    shape(2, 'Title', [2.2, 5.4, 29.4, 4], [
      { text: 'One PDF out of anything', size: 4000, bold: true, color: '2F6F4F' },
    ]),
    shape(3, 'Subtitle', [2.2, 9.8, 29.4, 2.4], [
      { text: 'Word, Excel, PowerPoint, PDFs and images — one polished pack.', size: 2000 },
    ]),
    shape(4, 'Rule', [2.2, 9.2, 12, 0.12], [{ text: ' ', size: 100 }], { fill: 'C25A32' }),
  ]),
  slide([
    shape(2, 'Title', [2.2, 1.6, 29.4, 2.6], [
      { text: 'Why it stays in the tab', size: 3200, bold: true, color: '2F6F4F' },
    ]),
    shape(3, 'Body', [2.2, 5, 29.4, 11], [
      { text: 'Nothing is uploaded — the network stays silent.', bullet: true, size: 2000 },
      { text: 'The converter arrives only when an office file does.', bullet: true, size: 2000 },
      { text: 'Second visit works with the network off.', bullet: true, size: 2000 },
    ]),
  ]),
  slide([
    shape(2, 'Title', [2.2, 1.6, 29.4, 2.6], [
      { text: 'Before and after', size: 3200, bold: true, color: '2F6F4F' },
    ]),
    shape(3, 'Left', [2.2, 5, 14, 10], [
      { text: 'Before', size: 2200, bold: true, align: 'ctr' },
      { text: 'Six files, three tools, one upload you regret.', size: 1800 },
    ], { fill: 'F3F1EC', outline: 'B9B5AB' }),
    shape(4, 'Right', [17.6, 5, 14, 10], [
      { text: 'After', size: 2200, bold: true, align: 'ctr', color: 'FFFFFF' },
      { text: 'One drop, one export, nothing leaves.', size: 1800, color: 'FFFFFF' },
    ], { fill: '2F6F4F' }),
  ]),
])

// pitch.pptx — two slides of freely positioned, overlapping shapes: the
// hardest layout for a converter that reflows instead of placing.
corpus['pitch.pptx'] = pptx([
  slide([
    shape(2, 'Accent', [0, 0, 8, 19.05], [{ text: ' ', size: 100 }], { fill: '2F6F4F' }),
    shape(3, 'Headline', [9.6, 4.4, 22, 5], [
      { text: 'The upload tax', size: 4400, bold: true, color: '1C1B19' },
    ]),
    shape(4, 'Standfirst', [9.6, 9.8, 22, 4], [
      { text: 'Every merge today costs a stranger a copy of your document.', size: 2000, color: '55504A' },
    ]),
  ]),
  slide([
    shape(2, 'Title', [2.2, 1.6, 29.4, 2.6], [
      { text: 'What we charge instead', size: 3200, bold: true, color: '2F6F4F' },
    ]),
    shape(3, 'Card one', [2.2, 5.2, 9.2, 9], [
      { text: 'Nothing', size: 2600, bold: true, align: 'ctr', color: '2F6F4F' },
      { text: 'No account, no upload, no queue.', size: 1600, align: 'ctr' },
    ], { fill: 'F3F1EC', outline: '2F6F4F' }),
    shape(4, 'Card two', [12.3, 5.2, 9.2, 9], [
      { text: 'One tab', size: 2600, bold: true, align: 'ctr', color: '2F6F4F' },
      { text: 'The engine lands only when you need it.', size: 1600, align: 'ctr' },
    ], { fill: 'F3F1EC', outline: '2F6F4F' }),
    shape(5, 'Card three', [22.4, 5.2, 9.2, 9], [
      { text: 'Offline', size: 2600, bold: true, align: 'ctr', color: '2F6F4F' },
      { text: 'Second visit needs no network at all.', size: 1600, align: 'ctr' },
    ], { fill: 'F3F1EC', outline: '2F6F4F' }),
  ]),
])

mkdirSync(outDir, { recursive: true })
for (const [name, bytes] of Object.entries(corpus)) {
  writeFileSync(join(outDir, name), bytes)
  console.log(`corpus: ${name} (${bytes.length} bytes)`)
}
console.log(`corpus: ${Object.keys(corpus).length} documents in ${outDir}`)
