import type { PDFDocument, PDFPage } from 'pdf-lib'
import type { PdfLib } from './pdf-lib'
import { placePng, type Placed } from './png'
import type { Source } from './types'

/** A4, in points: 1/72 of an inch. */
const PAPER = { long: 841.89, short: 595.28 }

/** Where a point of the stored picture belongs once the picture is upright.
 *  Both are measured from the top left corner, from 0 to 1. The numbers are the
 *  eight values of the EXIF orientation tag. */
type Turn = (u: number, v: number) => readonly [x: number, y: number]

const UPRIGHT: Turn = (u, v) => [u, v]

const TURNS = new Map<number, Turn>([
  [1, UPRIGHT],
  [2, (u, v) => [1 - u, v]],
  [3, (u, v) => [1 - u, 1 - v]],
  [4, (u, v) => [u, 1 - v]],
  [5, (u, v) => [v, u]],
  [6, (u, v) => [1 - v, u]],
  [7, (u, v) => [1 - v, 1 - u]],
  [8, (u, v) => [v, 1 - u]],
])

export type EmbeddedImage = { readonly image: Placed; readonly turn: Turn }

/** Put an image into a document as it is. Nothing in it changes, and it is packed
 *  again only where a PDF wants it another way (src/core/png.ts).
 *
 *  A camera stores the picture as its sensor saw it and adds a mark that says
 *  how it was held. Browsers follow the mark and most PDF readers do not. So
 *  the page does the turning, and the mark in the embedded copy is set to
 *  "upright", or a reader that does follow it would turn the picture twice. */
export async function embedImage(lib: PdfLib, output: PDFDocument, source: Source): Promise<EmbeddedImage> {
  if (source.kind === 'png') {
    // pdf-lib unpacks a picture to its pixels. That reads every kind, slowly.
    return { image: await placePng(lib, output, source.bytes) ?? await output.embedPng(source.bytes), turn: UPRIGHT }
  }
  const mark = orientationMark(source.bytes)
  if (mark === null) return { image: await output.embedJpg(source.bytes), turn: UPRIGHT }
  const bytes = source.bytes.slice()
  new DataView(bytes.buffer).setUint16(mark.at, 1, mark.littleEndian)
  return { image: await output.embedJpg(bytes), turn: TURNS.get(mark.value) ?? UPRIGHT }
}

/** Add a page that holds one image and nothing else: one pixel to one point,
 *  and scaled down when that would be larger than a sheet of A4. A photo has
 *  thousands of pixels, and a page of that size is wider than a door. */
export function addImagePage(lib: PdfLib, output: PDFDocument, { image, turn }: EmbeddedImage): PDFPage {
  const onItsSide = turn(1, 0)[0] === turn(0, 0)[0]
  const [across, down] = onItsSide ? [image.height, image.width] : [image.width, image.height]
  const scale = Math.min(1, PAPER.long / Math.max(across, down), PAPER.short / Math.min(across, down))
  const width = across * scale
  const height = down * scale

  // PDF draws an image into a square of 1 by 1 whose corner is at the bottom
  // left. The matrix says where that corner and the two beside it end up.
  const place = (u: number, v: number): [number, number] => {
    const [x, y] = turn(u, v)
    return [x * width, (1 - y) * height]
  }
  const [x0, y0] = place(0, 1)
  const [x1, y1] = place(1, 1)
  const [x2, y2] = place(0, 0)

  const page = output.addPage([width, height])
  page.pushOperators(
    lib.pushGraphicsState(),
    lib.concatTransformationMatrix(x1 - x0, y1 - y0, x2 - x0, y2 - y0, x0, y0),
    lib.drawObject(page.node.newXObject('Image', image.ref)),
    lib.popGraphicsState(),
  )
  return page
}

type OrientationMark = { readonly value: number; readonly at: number; readonly littleEndian: boolean }

/** Find the EXIF orientation tag of a JPEG: its value, and where it is. */
function orientationMark(jpeg: Uint8Array): OrientationMark | null {
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength)
  const APP1 = 0xffe1
  const START_OF_SCAN = 0xffda
  let at = 2
  while (at + 10 <= view.byteLength) {
    const marker = view.getUint16(at)
    if (marker < 0xff00 || marker === START_OF_SCAN) return null
    const end = at + 2 + view.getUint16(at + 2)
    if (marker === APP1 && view.getUint32(at + 4) === 0x45786966 && end <= view.byteLength) { // "Exif"
      return orientationInTiff(view, at + 10, end)
    }
    at = end
  }
  return null
}

/** EXIF is a small TIFF file: a byte order, then a list of 12-byte entries. */
function orientationInTiff(view: DataView, start: number, end: number): OrientationMark | null {
  if (start + 8 > end) return null
  const littleEndian = view.getUint16(start) === 0x4949
  const list = start + view.getUint32(start + 4, littleEndian)
  if (list + 2 > end) return null
  const count = view.getUint16(list, littleEndian)
  for (let entry = list + 2; entry < list + 2 + count * 12 && entry + 12 <= end; entry += 12) {
    if (view.getUint16(entry, littleEndian) !== 0x0112) continue
    return { value: view.getUint16(entry + 8, littleEndian), at: entry + 8, littleEndian }
  }
  return null
}
