import type { PDFDocument, PDFRef } from 'pdf-lib'
import type { PdfLib } from './pdf-lib'

/** PNG pictures, put into a PDF without unpacking them to pixels.
 *
 *  A PDF keeps a picture as a PNG does: rows packed with deflate, each with a
 *  filter in front that says how it was made easier to pack. So the packed data
 *  can go in as it is. Only a picture with transparency has to be taken apart,
 *  because a PDF wants that as a picture of its own. The filters work on each
 *  colour by itself, so the rows can be split without undoing them. */

type Png = {
  readonly width: number
  readonly height: number
  /** Bits for each value. */
  readonly depth: number
  /** Values for each pixel, without the one that says how solid it is. */
  readonly colours: 1 | 3
  readonly hasAlpha: boolean
  readonly palette: Uint8Array | null
  readonly packed: Uint8Array<ArrayBuffer>
}

/** A picture that is in a document. */
export type Placed = { readonly ref: PDFRef; readonly width: number; readonly height: number }

/** The kinds of PNG by their number: colours, and whether there is transparency. */
const KINDS = new Map<number, Pick<Png, 'colours' | 'hasAlpha'>>([
  [0, { colours: 1, hasAlpha: false }],
  [2, { colours: 3, hasAlpha: false }],
  [3, { colours: 1, hasAlpha: false }],
  [4, { colours: 1, hasAlpha: true }],
  [6, { colours: 3, hasAlpha: true }],
])
const PALETTE = 3

/** Take a PNG apart, or answer null for the rare kinds that a PDF cannot hold as
 *  they are: rows in seven passes, and transparency by colour. */
function parse(bytes: Uint8Array): Png | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let header: Omit<Png, 'palette' | 'packed'> & { readonly type: number } | null = null
  let palette: Uint8Array | null = null
  const pieces: Uint8Array[] = []
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at)
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const data = bytes.subarray(at + 8, at + 8 + length)
    if (data.length < length || name === 'IEND') break
    if (name === 'IHDR') {
      const type = data[9] ?? -1
      const kind = KINDS.get(type)
      const isPlain = data[10] === 0 && data[11] === 0 && data[12] === 0
      if (kind === undefined || !isPlain) return null
      header = { width: view.getUint32(at + 8), height: view.getUint32(at + 12), depth: data[8] ?? 0, type, ...kind }
    }
    if (name === 'tRNS' || name === 'acTL') return null
    if (name === 'PLTE') palette = data
    if (name === 'IDAT') pieces.push(data)
    at += length + 12
  }
  if (header === null || header.width === 0 || header.height === 0) return null
  if (header.type === PALETTE && palette === null) return null
  const { type, ...rest } = header
  return { ...rest, palette: type === PALETTE ? palette : null, packed: joined(pieces) }
}

function joined(pieces: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(pieces.reduce((total, { length }) => total + length, 0))
  let at = 0
  for (const piece of pieces) {
    all.set(piece, at)
    at += piece.length
  }
  return all
}

/** How long to work before the browser may draw, in milliseconds. Streams alone
 *  never let it: each step follows the one before in the same turn. */
const STRETCH = 30

/** Answers at once, and every so often only after the browser had its turn. */
function pacer(): () => Promise<void> | undefined {
  let since = performance.now()
  return () => {
    if (performance.now() - since < STRETCH) return undefined
    return new Promise((resolve) => {
      setTimeout(() => {
        since = performance.now()
        resolve()
      })
    })
  }
}

/** Send a file through in small pieces, so that no step takes long. */
const PIECE = 1 << 16

function inPieces(bytes: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array<ArrayBuffer>> {
  let at = 0
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close()
        return
      }
      controller.enqueue(bytes.subarray(at, at + PIECE))
      at += PIECE
    },
  })
}

function rowLength({ width, depth, colours, hasAlpha }: Png): number {
  return 1 + Math.ceil((width * depth * (colours + (hasAlpha ? 1 : 0))) / 8)
}

/** The rows, still filtered, a few at a time and never part of one. Throws when
 *  the packed data is damaged or holds another number of rows. */
async function* rowsOf(png: Png): AsyncGenerator<Uint8Array> {
  const length = rowLength(png)
  const pause = pacer()
  const reader = inPieces(png.packed).pipeThrough(new DecompressionStream('deflate')).getReader()
  let left = new Uint8Array(0)
  let count = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    const all = left.length === 0 ? value : joined([left, value])
    const whole = all.length - (all.length % length)
    count += whole / length
    if (whole > 0) yield all.subarray(0, whole)
    left = all.slice(whole)
    await pause()
  }
  if (left.length > 0 || count !== png.height) throw new RangeError('a PNG with too many or too few rows')
}

async function isWhole(png: Png): Promise<boolean> {
  const rows = rowsOf(png)
  try {
    while (!(await rows.next()).done);
    return true
  } catch {
    return false
  }
}

/** Whether a PNG is of a kind that `placePng` takes, and is all there. */
export async function isWholePng(bytes: Uint8Array): Promise<boolean> {
  const png = parse(bytes)
  return png !== null && isWhole(png)
}

/** Packs what it is given, and answers with all of it at the end. */
function packer(): { add(bytes: Uint8Array<ArrayBuffer>): Promise<void>; end(): Promise<Uint8Array> } {
  const stream = new CompressionStream('deflate')
  const writer = stream.writable.getWriter()
  const packed = new Response(stream.readable).arrayBuffer()
  return {
    add: (bytes) => writer.write(bytes),
    end: async () => {
      await writer.close()
      return new Uint8Array(await packed)
    },
  }
}

/** What a row holds, after each of the five filters, when every value is as solid
 *  as can be: the first pixel, and the others. It is not the same for the first
 *  row, which has nothing above it. */
const SOLID = {
  top: [[255, 255], [255, 0], [255, 255], [255, 128], [255, 0]],
  below: [[255, 255], [255, 0], [0, 0], [128, 0], [0, 0]],
} as const

type Split = { readonly colour: Uint8Array; readonly alpha: Uint8Array | null }

/** The colours and the transparency of a picture, each packed by itself. The
 *  second is null when the whole picture is solid. */
async function split(png: Png): Promise<Split> {
  const { width, depth, colours } = png
  const size = depth / 8
  const length = rowLength(png)
  const packers = [packer(), packer()] as const
  let isSolid = true
  let row = 0
  for await (const rows of rowsOf(png)) {
    const count = rows.length / length
    const colour = new Uint8Array(count * (1 + width * colours * size))
    const alpha = new Uint8Array(count * (1 + width * size))
    let from = 0
    let toColour = 0
    let toAlpha = 0
    for (let index = 0; index < count; index += 1, row += 1) {
      const filter = rows[from++] as number
      colour[toColour++] = filter
      alpha[toAlpha++] = filter
      const [first, others] = (row === 0 ? SOLID.top : SOLID.below)[filter] ?? [-1, -1]
      for (let pixel = 0; pixel < width; pixel += 1) {
        for (let byte = colours * size; byte > 0; byte -= 1) colour[toColour++] = rows[from++] as number
        const solid = pixel === 0 ? first : others
        for (let byte = size; byte > 0; byte -= 1) {
          const value = rows[from++] as number
          if (value !== solid) isSolid = false
          alpha[toAlpha++] = value
        }
      }
    }
    await Promise.all([packers[0].add(colour), packers[1].add(alpha)])
  }
  const [colour, alpha] = await Promise.all([packers[0].end(), packers[1].end()])
  return { colour, alpha: isSolid ? null : alpha }
}

/** Put a PNG into a document, or answer null for one that `isWholePng` turns down. */
export async function placePng({ PDFHexString }: PdfLib, output: PDFDocument, bytes: Uint8Array): Promise<Placed | null> {
  const png = parse(bytes)
  if (png === null) return null
  const { width, height, depth, colours, palette } = png
  const { context } = output

  const add = (packed: Uint8Array, values: 1 | 3, more: Parameters<typeof context.stream>[1]): PDFRef => context.register(context.stream(packed, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    BitsPerComponent: depth,
    Filter: 'FlateDecode',
    // 15 is "as in a PNG": every row names its own filter.
    DecodeParms: { Predictor: 15, Colors: values, BitsPerComponent: depth, Columns: width },
    ...more,
  }))

  if (png.hasAlpha) {
    const parts = await split(png).catch(() => null)
    if (parts === null) return null
    const { colour, alpha } = parts
    const SMask = alpha === null ? {} : { SMask: add(alpha, 1, { ColorSpace: 'DeviceGray' }) }
    return { ref: add(colour, colours, { ColorSpace: colours === 3 ? 'DeviceRGB' : 'DeviceGray', ...SMask }), width, height }
  }
  if (!await isWhole(png)) return null
  const last = Math.min(2 ** depth, Math.floor((palette?.length ?? 0) / 3)) - 1
  const ColorSpace = palette !== null
    ? ['Indexed', 'DeviceRGB', last, PDFHexString.of(Array.from(palette.subarray(0, (last + 1) * 3), (byte) => byte.toString(16).padStart(2, '0')).join(''))]
    : colours === 3 ? 'DeviceRGB' : 'DeviceGray'
  return { ref: add(png.packed, colours, { ColorSpace }), width, height }
}
