/** PNG pictures go into the PDF in the form they are packed in.
 *
 *  Unpacking one and packing it again took the page 13 seconds for a large
 *  picture. How each kind looks afterwards is in tests/matches-screen.spec.ts. */
import { deflateSync, inflateSync } from 'node:zlib'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { expect, it } from 'vitest'
import { addSource, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { filtered, loadOrThrow, pngOf, unfiltered } from './helpers'

const WIDTH = 13
const HEIGHT = 11

/** Rows of bytes that look like nothing in particular, and are always the same. */
const rowsOf = (length: number): Uint8Array[] => Array.from({ length: HEIGHT }, (_, y) =>
  Uint8Array.from({ length }, (_unused, x) => (x * x * 7 + y * 31 + x * y * 13) % 256))

/** The pictures inside the PDF that a PNG becomes. */
async function picturesFrom(png: Uint8Array): Promise<PDFRawStream[]> {
  const pdf = await PDFDocument.load(await exportPdf(addSource(emptyAssembly(), await loadOrThrow(png, 'picture.png'))))
  return pdf.context.enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
}

it.each([
  ['grey', 0, 8, WIDTH],
  ['black and white', 0, 1, Math.ceil(WIDTH / 8)],
  ['colour', 2, 8, WIDTH * 3],
  ['fine colour', 2, 16, WIDTH * 6],
  ['a palette', 3, 4, Math.ceil(WIDTH / 2)],
])('a picture in %s stays packed as it was', async (_, type, depth, rowLength) => {
  const packed = deflateSync(filtered(rowsOf(rowLength), Math.max(1, rowLength / WIDTH)))
  const before = type === 3 ? [['PLTE', Uint8Array.from({ length: 48 }, (_unused, at) => at * 5)] as const] : []
  const pictures = await picturesFrom(pngOf({ width: WIDTH, height: HEIGHT, depth, type, before, packed }))
  expect(pictures).toHaveLength(1)
  expect(Buffer.from(pictures[0]?.contents ?? []).equals(packed)).toBe(true)
})

it.each([
  ['colour', 6, 8, 3],
  ['fine colour', 6, 16, 3],
  ['grey', 4, 8, 1],
])('the transparency of a picture in %s becomes a picture beside it, and no pixel changes', async (_, type, depth, colours) => {
  const bytes = depth / 8
  const step = (colours + 1) * bytes
  const rows = rowsOf(WIDTH * step)
  const pictures = await picturesFrom(pngOf({ width: WIDTH, height: HEIGHT, depth, type, packed: deflateSync(filtered(rows, step)) }))
  expect(pictures).toHaveLength(2)

  const part = (from: number, to: number): Uint8Array[] => rows.map((row) => row.filter((_unused, at) => at % step >= from && at % step < to))
  const stored = (alpha: boolean, own: number): Uint8Array[] => {
    const picture = pictures.find(({ dict }) => dict.has(PDFName.of('SMask')) !== alpha)
    return unfiltered(inflateSync(picture?.contents ?? new Uint8Array()), WIDTH * own, own)
  }
  expect(stored(false, colours * bytes)).toEqual(part(0, colours * bytes))
  expect(stored(true, bytes)).toEqual(part(colours * bytes, step))
})

it.each([8, 16])('a picture that could be transparent and is not has no second picture, at %d bits', async (depth) => {
  const step = depth / 2
  const rows = rowsOf(WIDTH * step).map((row) => row.map((byte, at) => (at % step >= step * 0.75 ? 255 : byte)))
  const png = (own: readonly Uint8Array[]): Uint8Array => pngOf({ width: WIDTH, height: HEIGHT, depth, type: 6, packed: deflateSync(filtered(own, step)) })
  expect(await picturesFrom(png(rows))).toHaveLength(1)

  // One pixel is enough, wherever it is.
  for (const [y, x] of [[0, 0], [0, 5], [3, 0], [4, 12], [7, 6], [10, 12]] as const) {
    const almost = rows.map((row, index) => row.map((byte, at) => (index === y && at === x * step + step - 1 ? 254 : byte)))
    expect(await picturesFrom(png(almost)), `row ${y}, pixel ${x}`).toHaveLength(2)
  }
})

it('takes what there is of a picture that stops half way', async () => {
  const packed = deflateSync(filtered(rowsOf(WIDTH * 3), 3))
  const cut = pngOf({ width: WIDTH, height: HEIGHT, depth: 8, type: 2, packed: packed.subarray(0, packed.length >> 1) })
  expect(await picturesFrom(cut)).toHaveLength(1)
})
