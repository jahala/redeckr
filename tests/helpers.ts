import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import { decodePDFRawStream, PDFDocument, PDFRawStream, StandardFonts, rgb } from 'pdf-lib'
// The legacy build is the one that runs outside a browser: no worker, no DOM.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { loadSource } from '../src/core/load'
import type { Source } from '../src/core/types'
import { deflatedEntry, inflate, readZipEntries, writeZip } from '../src/core/zip'

/** Build a real PDF whose pages have the given [width, height] sizes.
 *  Distinct sizes make each page identifiable after a lossless copy, and so
 *  does `mark`, which is written on every page. */
export async function makePdf(
  pageSizes: ReadonlyArray<readonly [number, number]>,
  mark = 'page',
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  pageSizes.forEach(([width, height], index) => {
    const page = doc.addPage([width, height])
    page.drawText(`${mark} ${index + 1} of ${pageSizes.length}`, {
      x: 8,
      y: height / 2,
      size: 10,
      font,
      color: rgb(0.1, 0.1, 0.1),
    })
  })
  return doc.save()
}

/** The [width, height] of every page in a PDF, in document order. */
export async function pageSizesOf(bytes: Uint8Array): Promise<Array<[number, number]>> {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map((page) => {
    const { width, height } = page.getSize()
    return [width, height]
  })
}

export async function loadOrThrow(bytes: Uint8Array, fileName: string): Promise<Source> {
  const result = await loadSource(bytes, fileName)
  if (!result.ok) throw new Error(`fixture ${fileName} failed to load: ${result.error.reason}`)
  return result.value
}

export function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(fileURLToPath(new URL(`fixtures/${name}`, import.meta.url))))
}

/** One of the ten conversion documents in tests/corpus/. */
export function corpusBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(fileURLToPath(new URL(`corpus/${name}`, import.meta.url))))
}

/** pdf.js draws the fonts a PDF names but does not carry from these files. */
const STANDARD_FONTS = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url))

/** The text of every page of a PDF, in document order — what a reader would
 *  actually see on paper. Extraction splits runs at kerning and line breaks,
 *  so compare character sequences with whitespace removed, never words. */
export async function pdfTextByPage(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), standardFontDataUrl: STANDARD_FONTS }).promise
  const pages: string[] = []
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number)
    const content = await page.getTextContent()
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '))
  }
  return pages
}

/** The same workbook with one XML part rewritten — how a claim is falsified
 *  here. Change the one fact the decision is supposed to rest on, and the
 *  decision has to move; if it does not, it was resting on something else. */
export async function withPart(
  bytes: Uint8Array,
  path: string,
  rewrite: (xml: string) => string,
): Promise<Uint8Array> {
  const entries = await readZipEntries(bytes)
  if (entries === null) throw new Error('the corpus workbook is not a readable package')
  const rewritten = await Promise.all(entries.map(async (entry) => {
    if (entry.name !== path) return entry
    const xml = await inflate(entry)
    if (xml === null) throw new Error(`${path} could not be read`)
    return deflatedEntry(path, new TextEncoder().encode(rewrite(new TextDecoder().decode(xml))))
  }))
  return writeZip(rewritten)
}

/** Everything a PDF holds, whether or not a page shows it: every object, with
 *  its streams unpacked. Text drawn by pdf-lib is written in hexadecimal, so it
 *  is looked for in both spellings. */
export async function holdsText(bytes: Uint8Array, text: string): Promise<boolean> {
  const doc = await PDFDocument.load(bytes)
  const all = doc.context.enumerateIndirectObjects().map(([, object]) => (
    // pdf-lib does not unpack a photo, and there is no text in one.
    object instanceof PDFRawStream && !object.dict.toString().includes('/DCTDecode')
      ? `${object.dict.toString()} ${Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')}`
      : object.toString()
  )).join('\n')
  const hex = Buffer.from(text, 'latin1').toString('hex').toUpperCase()
  return all.includes(text) || all.includes(hex)
}

/** The fixture photo with the mark a camera leaves about how it was held: 1 is
 *  upright, 6 and 8 are on their sides, 2, 4, 5 and 7 are mirrored. */
export function cameraPhoto(orientation: number): Uint8Array {
  const photo = fixtureBytes('photo.jpg')
  const exif = Buffer.from('Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\0\0\0\0\0\0\0\0', 'latin1')
  exif.writeUInt16LE(orientation, 24)
  const head = Buffer.from([0xff, 0xe1, 0, 0])
  head.writeUInt16BE(exif.length + 2, 2)
  return new Uint8Array(Buffer.concat([photo.subarray(0, 2), head, exif, photo.subarray(2)]))
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const frame = Buffer.alloc(8)
  frame.writeUInt32BE(data.length, 0)
  frame.writeUInt32BE(crc32(body), 4)
  return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)])
}

export interface PngParts {
  readonly width: number
  readonly height: number
  readonly depth: number
  /** 0 grey, 2 colour, 3 palette, 4 grey and transparency, 6 colour and transparency. */
  readonly type: number
  readonly interlaced?: boolean
  /** Chunks before the picture, such as the palette. */
  readonly before?: ReadonlyArray<readonly [type: string, data: Uint8Array]>
  /** The rows, each with its filter byte, packed. */
  readonly packed: Uint8Array
}

/** A PNG of these parts. The packed rows are cut in two chunks, as they may be. */
export function pngOf({ width, height, depth, type, interlaced = false, before = [], packed }: PngParts): Uint8Array {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([depth, type, 0, 0, interlaced ? 1 : 0], 8)
  const middle = packed.length >> 1
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    ...before.map(([name, data]) => pngChunk(name, data)),
    pngChunk('IDAT', packed.subarray(0, middle)),
    pngChunk('IDAT', packed.subarray(middle)),
    pngChunk('IEND', new Uint8Array(0)),
  ]))
}

/** What a PNG or a PDF guesses for a byte from those to the left, above, and above
 *  the left one, for each of the five filters. */
const GUESSES: ReadonlyArray<(left: number, up: number, corner: number) => number> = [
  () => 0,
  (left) => left,
  (_, up) => up,
  (left, up) => (left + up) >> 1,
  (left, up, corner) => {
    const guess = left + up - corner
    const [toLeft, toUp, toCorner] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)]
    return toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner
  },
]

/** Store the rows of a picture as a PNG does, with each filter in turn. `step` is
 *  how many bytes a pixel takes, and at least one. */
export function filtered(rows: readonly Uint8Array[], step: number): Buffer {
  return Buffer.concat(rows.map((row, index) => {
    const above = rows[index - 1]
    const guess = GUESSES[index % 5] as (typeof GUESSES)[number]
    return Buffer.from([index % 5, ...row.map((byte, at) =>
      byte - guess(row[at - step] ?? 0, above?.[at] ?? 0, above?.[at - step] ?? 0))])
  }))
}

/** The rows of a picture again, from what `filtered` or a PDF holds. */
export function unfiltered(data: Uint8Array, rowLength: number, step: number): Uint8Array[] {
  const rows: Uint8Array[] = []
  for (let start = 0; start < data.length; start += rowLength + 1) {
    const guess = GUESSES[data[start] ?? 0] as (typeof GUESSES)[number]
    const above = rows.at(-1)
    const row = new Uint8Array(rowLength)
    for (let at = 0; at < rowLength; at += 1) {
      row[at] = (data[start + 1 + at] ?? 0) + guess(row[at - step] ?? 0, above?.[at] ?? 0, above?.[at - step] ?? 0)
    }
    rows.push(row)
  }
  return rows
}

/** A white PNG of any size. It is small on disk however large it is on screen. */
export function blankPng(width: number, height: number): Uint8Array {
  // One row, white, repeated: a filter byte and then three bytes a pixel.
  const row = Buffer.alloc(1 + width * 3, 255)
  row[0] = 0
  const rows = Buffer.concat(Array.from({ length: height }, () => row))
  return pngOf({ width, height, depth: 8, type: 2, packed: deflateSync(rows, { level: 1 }) })
}

/** The corpus deck with these PNG pictures on its first slide. */
export async function deckWithPictures(pictures: readonly Uint8Array[]): Promise<Uint8Array> {
  const slide = 'ppt/slides/slide1.xml'
  const relations = 'ppt/slides/_rels/slide1.xml.rels'
  const types = '[Content_Types].xml'
  const place = (index: number): string => `<p:pic><p:nvPicPr><p:cNvPr id="${900 + index}" name="Picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="rIdPicture${index}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
    + '<p:spPr><a:xfrm><a:off x="1000000" y="1000000"/><a:ext cx="4000000" cy="4000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
  const relate = (index: number): string => `<Relationship Id="rIdPicture${index}" Target="../media/picture${index}.png"`
    + ' Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"/>'
  let deck = await withPart(corpusBytes('deck.pptx'), slide, (xml) => xml.replace('</p:spTree>', `${pictures.map((_, index) => place(index)).join('')}</p:spTree>`))
  deck = await withPart(deck, relations, (xml) => xml.replace('</Relationships>', `${pictures.map((_, index) => relate(index)).join('')}</Relationships>`))
  deck = await withPart(deck, types, (xml) => (xml.includes('Extension="png"')
    ? xml
    : xml.replace(/<Default /, '<Default Extension="png" ContentType="image/png"/><Default ')))
  const entries = await readZipEntries(deck)
  if (entries === null) throw new Error('the deck is not a readable package')
  const added = await Promise.all(pictures.map((picture, index) => deflatedEntry(`ppt/media/picture${index}.png`, picture)))
  return writeZip([...entries, ...added])
}

/** A bookmark: its title, the page it leads to, from 0, and those under it. */
export type Chapter = readonly [title: string, page: number | null, ...under: Chapter[]]

/** The bookmarks of a PDF, as a reader finds them. */
export async function chaptersOf(bytes: Uint8Array): Promise<Chapter[]> {
  const doc = await getDocument({ data: bytes.slice() }).promise
  type Item = Awaited<ReturnType<typeof doc.getOutline>>[number]
  const read = (items: readonly Item[]): Promise<Chapter[]> => Promise.all(items.map(async ({ title, dest, items: under }) => {
    const place = Array.isArray(dest) ? (dest as [Parameters<typeof doc.getPageIndex>[0]])[0] : null
    return [title, place === null ? null : await doc.getPageIndex(place), ...await read(under as Item[])] as const
  }))
  return read((await doc.getOutline() as Item[] | null) ?? [])
}
