// Read an OOXML package well enough to say what a faithful conversion of it
// must contain, and write one back out. Used by the conversion checks so their
// expectations are DERIVED FROM THE INPUT rather than written down beside it:
// the assertions hold for any docx, xlsx or pptx, not for the ten in
// tests/corpus/. The writing half is how those inputs are made — the corpus
// generator authors packages with it, and a test can re-author a package it
// has read to obtain a variant the corpus does not contain.
//
// Only the parts of ZIP and OOXML this needs are implemented — no archive
// dependency for a build-time helper.
import { deflateRawSync, inflateRawSync } from 'node:zlib'

/** The parts of an OOXML file by name. @typedef {Map<string, Buffer>} Package */

/** Every entry of a ZIP archive, by name, decompressed.
 *  @param {Buffer} buffer
 *  @returns {Package} */
export function readPackage(buffer) {
  const endIndex = findEndOfCentralDirectory(buffer)
  if (endIndex === -1) throw new Error('not a ZIP archive: no end-of-central-directory record')
  const count = buffer.readUInt16LE(endIndex + 10)
  let cursor = buffer.readUInt32LE(endIndex + 16)
  const parts = new Map()
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('corrupt central directory')
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength)

    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const data = buffer.subarray(dataStart, dataStart + compressedSize)
    parts.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data))

    cursor += 46 + nameLength + extraLength + commentLength
  }
  return parts
}

/** @param {Buffer} buffer */
function findEndOfCentralDirectory(buffer) {
  // The record is 22 bytes plus a comment of at most 64 KiB.
  const floor = Math.max(0, buffer.length - 22 - 0xffff)
  for (let i = buffer.length - 22; i >= floor; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i
  }
  return -1
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

/** @param {Buffer} buf */
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = /** @type {number} */ (CRC_TABLE[(c ^ byte) & 0xff]) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/**
 * A ZIP archive holding these entries, in the order given. `entries` are
 * `[name, string | Buffer]` pairs — the Map `readPackage` returns is one such
 * iterable, so a package can be read, edited and written back.
 *
 * Timestamps are fixed at 1980-01-01 and the deflate level is constant, so the
 * same parts always produce the same bytes: a generated fixture that changes
 * only when its content changes is one a reviewer can trust.
 * @param {Iterable<readonly string[] | readonly [string, string | Buffer]>} entries
 */
export function writePackage(entries) {
  const list = [...entries]
  /** @type {Buffer[]} */
  const locals = []
  /** @type {Buffer[]} */
  const central = []
  let offset = 0
  for (const [name, content] of list) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
    const deflated = deflateRawSync(raw, { level: 9 })
    // Store when deflating does not pay — keeps the tiniest parts inspectable.
    const stored = deflated.length >= raw.length
    const body = stored ? raw : deflated
    const method = stored ? 0 : 8
    const nameBuf = Buffer.from(name, 'utf8')
    const checksum = crc32(raw)

    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0, 6)
    header.writeUInt16LE(method, 8)
    header.writeUInt16LE(0, 10)    // the fixed 1980-01-01 timestamp: time,
    header.writeUInt16LE(0x21, 12) // then date
    header.writeUInt32LE(checksum, 14)
    header.writeUInt32LE(body.length, 18)
    header.writeUInt32LE(raw.length, 22)
    header.writeUInt16LE(nameBuf.length, 26)
    header.writeUInt16LE(0, 28)
    locals.push(header, nameBuf, body)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(0, 8)
    entry.writeUInt16LE(method, 10)
    entry.writeUInt16LE(0, 12)
    entry.writeUInt16LE(0x21, 14)
    entry.writeUInt32LE(checksum, 16)
    entry.writeUInt32LE(body.length, 20)
    entry.writeUInt32LE(raw.length, 24)
    entry.writeUInt16LE(nameBuf.length, 28)
    entry.writeUInt16LE(0, 30)
    entry.writeUInt16LE(0, 32)
    entry.writeUInt16LE(0, 34)
    entry.writeUInt16LE(0, 36)
    entry.writeUInt32LE(0, 38)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, nameBuf)
    offset += header.length + nameBuf.length + body.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(list.length, 8)
  end.writeUInt16LE(list.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

/** @type {Record<string, string>} */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** @param {string} text */
function unescapeXml(text) {
  return text.replace(/&(amp|lt|gt|quot|apos|#x?[0-9a-fA-F]+);/g, (whole, /** @type {string} */ name) => {
    const entity = ENTITIES[name]
    if (entity !== undefined) return entity
    const code = name.startsWith('#x') || name.startsWith('#X')
      ? Number.parseInt(name.slice(2), 16)
      : Number.parseInt(name.slice(1), 10)
    return Number.isNaN(code) ? whole : String.fromCodePoint(code)
  })
}

/** The text of every `<tag>…</tag>` in an XML part, in document order.
 *  @param {string} xml @param {string} tag */
function textElements(xml, tag) {
  const matches = xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))
  return [...matches].map((match) => unescapeXml(match[1] ?? ''))
}

/** A part the package cannot be read without. @param {Package} pack @param {string} name */
function partText(pack, name) {
  const part = pack.get(name)
  if (part === undefined) throw new Error(`the package has no ${name}`)
  return part.toString('utf8')
}

/** @param {Package} pack @param {RegExp} pattern */
function partsMatching(pack, pattern) {
  return [...pack.entries()]
    .filter(([name]) => pattern.test(name))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .map(([, data]) => data.toString('utf8'))
}

const FORMATS = {
  docx: { parts: /^word\/(document|header\d*|footer\d*)\.xml$/, tag: 'w:t' },
  pptx: { parts: /^ppt\/slides\/slide\d+\.xml$/, tag: 'a:t' },
}

// ── Spreadsheets ────────────────────────────────────────────────────────────
// A workbook is the one format whose authored text is not all meant for paper.
// When a sheet declares a print area, the author has drawn the line themselves:
// inside it is the document, outside it is working material — a comment column,
// a scratch total, a note to nobody. A conversion that printed it would be
// wrong, so what is expected of the PDF is what the print area encloses.

const A1 = /^\$?([A-Z]*)\$?(\d*)$/

/** One attribute out of a captured attribute list — the list has no leading
 *  space, so the first attribute is as valid a match as any later one.
 *  @param {string | undefined} attributes @param {string} name */
function attr(attributes, name) {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes ?? '')?.[1] ?? null
}

/** @param {string} letters */
function columnNumber(letters) {
  let column = 0
  for (const letter of letters) column = column * 26 + (letter.charCodeAt(0) - 64)
  return column
}

/** `$B$7` as numbers. A half that is not named, as in `$A:$E`, is null.
 *  @param {string} reference */
function cellAt(reference) {
  const match = A1.exec(reference)
  if (match === null) return null
  const [, letters = '', digits = ''] = match
  return {
    column: letters === '' ? null : columnNumber(letters),
    row: digits === '' ? null : Number(digits),
  }
}

/** The box a print area encloses, as `[firstColumn, firstRow, lastColumn,
 *  lastRow]`. Several ranges are covered by their union; a range naming whole
 *  columns (`$A:$E`) or whole rows leaves that dimension open.
 *  @typedef {[number, number, number, number]} Box
 *  @param {string} definition
 *  @returns {Box | null} */
function boundsOf(definition) {
  /** @type {Box} */
  let box = [Infinity, Infinity, 0, 0]
  for (const range of definition.split(',')) {
    const ends = range.slice(range.lastIndexOf('!') + 1).split(':').map((end) => cellAt(end.trim()))
    if (ends.some((end) => end === null)) return null
    const columns = ends.map((end) => end?.column ?? null)
    const rows = ends.map((end) => end?.row ?? null)
    box = [
      Math.min(box[0], ...columns.map((column) => column ?? 1)),
      Math.min(box[1], ...rows.map((row) => row ?? 1)),
      Math.max(box[2], ...columns.map((column) => column ?? Infinity)),
      Math.max(box[3], ...rows.map((row) => row ?? Infinity)),
    ]
  }
  return box[2] === 0 ? null : box
}

/** @param {Box} box @param {string} reference */
function encloses(box, reference) {
  const cell = cellAt(reference)
  if (cell === null) return true
  const { column, row } = cell
  if (column === null || row === null) return true
  return column >= box[0] && column <= box[2] && row >= box[1] && row <= box[3]
}

/** Print areas by sheet index — a print area is a built-in defined name scoped
 *  to its sheet, which is what localSheetId says.
 *  @param {string} workbook */
function printAreasOf(workbook) {
  /** @type {Map<number, Box>} */
  const areas = new Map()
  for (const match of workbook.matchAll(/<definedName\s([^>]*)>([^<]*)<\/definedName>/g)) {
    const sheet = attr(match[1], 'localSheetId')
    if (attr(match[1], 'name') !== '_xlnm.Print_Area' || sheet === null) continue
    const box = boundsOf(unescapeXml(match[2] ?? ''))
    if (box !== null) areas.set(Number(sheet), box)
  }
  return areas
}

/** The workbook's shared strings, in the order cells address them by index.
 *  @param {Package} pack */
function sharedStringsOf(pack) {
  const part = pack.get('xl/sharedStrings.xml')
  if (part === undefined) return []
  return [...part.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((match) => textElements(match[1] ?? '', 't').join(''))
}

/** The text a cell carries: inline, shared, or a formula's cached string.
 *  @param {string} body @param {string} type @param {string[]} shared */
function cellText(body, type, shared) {
  if (type === 's') return shared[Number(textElements(body, 'v')[0] ?? -1)] ?? ''
  if (type === 'inlineStr') return textElements(body, 't').join('')
  if (type === 'str') return textElements(body, 'v')[0] ?? ''
  return ''
}

/** Worksheet parts in workbook order, resolved through the relationships
 *  rather than trusting the sheet1.xml, sheet2.xml naming habit.
 *  @param {Package} pack */
function worksheetsInOrder(pack) {
  const workbook = partText(pack, 'xl/workbook.xml')
  const rels = pack.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? ''
  /** @type {Map<string, string>} */
  const targets = new Map()
  for (const match of rels.matchAll(/<Relationship\s([^>]*)\/?>/g)) {
    const id = attr(match[1], 'Id')
    const target = attr(match[1], 'Target')
    if (id === null || target === null || attr(match[1], 'Type')?.endsWith('/worksheet') !== true) continue
    targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`)
  }
  return [...workbook.matchAll(/<sheet\s([^>]*)\/?>/g)]
    .map((match) => pack.get(targets.get(attr(match[1], 'r:id') ?? '') ?? ''))
}

/** Every string a faithful print of this workbook must carry, sheet by sheet.
 *  @param {Package} pack */
function spreadsheetStrings(pack) {
  const areas = printAreasOf(partText(pack, 'xl/workbook.xml'))
  const shared = sharedStringsOf(pack)
  return worksheetsInOrder(pack).flatMap((part, index) => {
    if (part === undefined) return []
    const box = areas.get(index)
    const strings = []
    for (const match of part.toString('utf8').matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const reference = attr(match[1], 'r')
      if (reference === null) continue
      if (box !== undefined && !encloses(box, reference)) continue
      const text = cellText(match[2] ?? '', attr(match[1], 't') ?? 'n', shared)
      if (text !== '') strings.push(unescapeXml(text))
    }
    return strings
  })
}

/** docx | xlsx | pptx, decided by what the package actually holds.
 *  @param {Package} pack */
function formatOf(pack) {
  if (pack.has('word/document.xml')) return 'docx'
  if (pack.has('xl/workbook.xml')) return 'xlsx'
  if (pack.has('ppt/presentation.xml')) return 'pptx'
  throw new Error('not a docx, xlsx or pptx package')
}

/** A point is 12 700 EMU — the unit slide geometry is authored in. */
const EMU_PER_POINT = 12700

/**
 * The geometry a faithful PDF of a presentation must have: one page per slide,
 * each page the size the deck itself declares. Both come from
 * `ppt/presentation.xml` — `<p:sldIdLst>` is the presentation's own ordered
 * list of slides, and `<p:sldSz>` its page size in EMU. Nothing here knows
 * about 16:9 or any other shape: a deck states its dimensions and the
 * conversion either keeps them or does not.
 * @param {Package} pack
 */
function slideGeometry(pack) {
  const xml = partText(pack, 'ppt/presentation.xml')

  const list = xml.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/)
  const slides = list === null ? 0 : [...(list[1] ?? '').matchAll(/<p:sldId[\s/>]/g)].length

  const size = xml.match(/<p:sldSz\s[^>]*>/)
  if (size === null) throw new Error('presentation declares no slide size')
  const cx = Number(size[0].match(/\scx="(\d+)"/)?.[1])
  const cy = Number(size[0].match(/\scy="(\d+)"/)?.[1])
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || cx <= 0 || cy <= 0) {
    throw new Error(`unreadable slide size: ${size[0]}`)
  }
  return { slides, width: cx / EMU_PER_POINT, height: cy / EMU_PER_POINT }
}

/** `slideGeometry` for a package still in its bytes. Sizes are in PDF points.
 *  @typedef {ReturnType<typeof slideGeometry>} SlideGeometry
 *  @param {Buffer} buffer */
export function slideGeometryOf(buffer) {
  return slideGeometry(readPackage(buffer))
}

/**
 * What a faithful PDF of this document must contain:
 * - `strings`: the text the document asks to be printed, in document order —
 *   for a workbook that declares a print area, what the print area encloses
 * - `minPages` / `maxPages`: the page count the document's own structure
 *   implies. Slides map one-to-one onto pages, so a presentation is exact; a
 *   text document's page breaks and a workbook's sheets are lower bounds,
 *   since content also flows onto pages of its own.
 * @param {Buffer} buffer
 */
export function expectationsFor(buffer) {
  const pack = readPackage(buffer)
  const format = formatOf(pack)

  if (format === 'xlsx') {
    const workbook = partText(pack, 'xl/workbook.xml')
    const sheets = [...workbook.matchAll(/<sheet\s/g)].length
    return { format, strings: spreadsheetStrings(pack), minPages: sheets, maxPages: Infinity }
  }

  const { parts, tag } = FORMATS[format]
  const strings = partsMatching(pack, parts).flatMap((part) => textElements(part, tag))
  if (format === 'pptx') {
    const { slides } = slideGeometry(pack)
    return { format, strings, minPages: slides, maxPages: slides }
  }
  const document = partText(pack, 'word/document.xml')
  const breaks = [...document.matchAll(/<w:br\s[^>]*w:type="page"|<w:pageBreakBefore\/?>/g)].length
  return { format, strings, minPages: breaks + 1, maxPages: Infinity }
}

const SHORTEST_TELLING_TEXT = 12

/**
 * Compare authored text against a PDF's text layer with whitespace removed:
 * PDF extraction splits runs at line breaks and kerning boundaries, so only
 * the character sequence is meaningful. Short fragments are skipped — they
 * collide by chance and would make the comparison meaningless.
 * @param {readonly string[]} strings
 * @param {string} pdfText
 */
export function missingStrings(strings, pdfText) {
  const haystack = pdfText.replace(/\s+/g, '')
  return strings
    .map((s) => s.replace(/\s+/g, ''))
    .filter((s) => s.length >= SHORTEST_TELLING_TEXT)
    .filter((s) => !haystack.includes(s))
}

/**
 * The page count the authoring application recorded the last time it saved
 * this document: docProps/app.xml's `<Pages>`, which Word (and every other
 * word processor that writes OOXML) fills in from its own paginated layout.
 * It is therefore the count the document printed to on the desktop it came
 * from, stated by the application that laid it out — the only page count a
 * converter can be held to without a second layout engine to ask.
 *
 * Null when the package records none: not every producer writes docProps, and
 * a caller has to decide for itself what an unstated count means.
 * @param {Buffer} buffer
 */
export function declaredPageCount(buffer) {
  const app = readPackage(buffer).get('docProps/app.xml')
  if (app === undefined) return null
  const pages = /<Pages>\s*(\d+)\s*<\/Pages>/.exec(app.toString('utf8'))
  return pages === null ? null : Number(pages[1])
}
