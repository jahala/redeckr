import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Rotation, Source } from '../core/types'

/** How wide a page is drawn, in dots: it is about 200 pixels wide on the board,
 *  and a sharp screen has two dots for each. */
const THUMB_WIDTH = 400

/** How many pages are drawn at the same time. A scanned page takes tens of
 *  megabytes while it is drawn, so drawing all of a large file at once takes
 *  gigabytes. */
const DRAWN_AT_ONCE = 3

const openDocs = new Map<string, Promise<PDFDocumentProxy>>()
const rendered = new Map<string, Promise<HTMLElement>>()

/** How a page was drawn, for each page that is now shown smaller (`sharpen`). */
const drawings = new WeakMap<Element, OffscreenCanvas>()

/** pdf.js and its worker, fetched the first time a PDF page needs drawing. The
 *  build named "legacy" also runs in browsers that are a year or two old.
 *  Nothing is rendered on first paint, so nothing about pdf.js belongs in the
 *  first-paint bundle; the worker URL has to be resolved after the library
 *  loads, which is why both imports live behind the same await. */
let pdfjsReady: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | null = null

/** The programs with which pdf.js reads the formats of scans. It asks for them by
 *  name, and here a file has a hash in its name. Each is fetched when a scan
 *  needs it. */
const DECODERS: Readonly<Record<string, () => Promise<{ readonly default: string }>>> = {
  'openjpeg.wasm': () => import('pdfjs-dist/wasm/openjpeg.wasm?url'), // JPEG 2000
  'jbig2.wasm': () => import('pdfjs-dist/wasm/jbig2.wasm?url'), // JBIG2 and fax
}

class Decoders {
  async fetch({ filename }: { readonly filename: string }): Promise<Uint8Array> {
    const address = await DECODERS[filename]?.()
    if (address === undefined) throw new Error(`pdf.js asks for ${filename}, which this app does not have`)
    const response = await fetch(address.default)
    if (!response.ok) throw new Error(`${filename} answered ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

async function loadPdfjs(): Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { default: workerUrl } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  return pdfjs
}

async function openPdf(source: Source): Promise<PDFDocumentProxy> {
  pdfjsReady ??= loadPdfjs()
  const pdfjs = await pdfjsReady
  let doc = openDocs.get(source.id)
  if (doc === undefined) {
    // pdf.js transfers the buffer to its worker; hand it a copy so the
    // source bytes stay intact for the lossless export.
    doc = pdfjs.getDocument({ data: source.bytes.slice(), BinaryDataFactory: Decoders }).promise
    openDocs.set(source.id, doc)
  }
  return doc
}

let drawing = 0
const queue: Array<() => void> = []

/** Do `work` when fewer than DRAWN_AT_ONCE others are under way, in the order
 *  asked for. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (drawing < DRAWN_AT_ONCE) drawing += 1
  else await new Promise<void>((begin) => { queue.push(begin) })
  try {
    return await work()
  } finally {
    // The place goes straight to the next in line, so `drawing` stays as it is.
    const next = queue.shift()
    if (next === undefined) drawing -= 1
    else next()
  }
}

/** Draw a page of a PDF, `across` dots wide. */
export async function drawPdfPage(source: Source, pageIndex: number, across: number): Promise<HTMLCanvasElement> {
  const doc = await openPdf(source)
  const page = await doc.getPage(pageIndex + 1)
  // Default viewport honors the page's own rotation metadata, so the
  // thumbnail shows exactly what the exported page will show.
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: across / base.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  try {
    await page.render({ canvas, viewport }).promise
  } finally {
    // Lets go of the decoded images, which are far larger than the preview.
    page.cleanup()
  }
  return canvas
}

function renderImage(source: Source): Promise<HTMLElement> {
  return new Promise((resolve, reject) => {
    const type = source.kind === 'jpeg' ? 'image/jpeg' : 'image/png'
    const url = URL.createObjectURL(new Blob([source.bytes as BlobPart], { type }))
    const image = new Image()
    // Decorative: the tile around it already says which page this is, and a
    // screen reader reading "logo.png, image" after that only repeats it.
    image.alt = ''
    // The tile is what moves. A picture dragged by itself counts as a file.
    image.draggable = false
    image.onload = () => resolve(image)
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`“${source.name}” failed to decode for preview`))
    }
    image.src = url
  })
}

/** One thumbnail element per source page, rendered once and cached —
 *  reordering moves DOM nodes, it never re-renders. */
export function thumbnailFor(source: Source, pageIndex: number): Promise<HTMLElement> {
  const key = `${source.id}:${pageIndex}`
  let element = rendered.get(key)
  if (element === undefined) {
    element = source.kind === 'pdf' ? inTurn(() => drawPdfPage(source, pageIndex, THUMB_WIDTH)) : renderImage(source)
    rendered.set(key, element)
  }
  return element
}

/** The tallest space a page gets, as height over width. A photographed till
 *  receipt would otherwise make its whole row as long as itself. */
const TALLEST = 2

/** How a picture of `width` by `height` is shown with extra quarter-turns on it.
 *
 *  `shape` is the space it takes, as width over height: as wide as the tile and
 *  as high as the turned page needs. A turn happens after layout, so `across`,
 *  the width of the picture before the turn, is a share of the tile's width that
 *  makes it fill that space afterwards. */
export function fitted(width: number, height: number, rotation: Rotation): { shape: number; across: number } {
  const onItsSide = rotation % 180 !== 0
  const ratio = onItsSide ? width / height : height / width
  const shownWidth = Math.min(1, TALLEST / ratio)
  const shownHeight = shownWidth * ratio
  return { shape: 1 / shownHeight, across: onItsSide ? shownHeight : shownWidth }
}

export interface Size {
  readonly width: number
  readonly height: number
}

/** The size a picture was made in, however small it is shown now. */
export function sizeOf(picture: HTMLElement): Size {
  return drawings.get(picture)
    ?? (picture instanceof HTMLImageElement
      ? { width: picture.naturalWidth, height: picture.naturalHeight }
      : picture instanceof HTMLCanvasElement ? picture : { width: 1, height: 1 })
}

/** Put a picture in the middle of its box, turned.
 *
 *  It is placed by its corner and an upright one has no transform, because a
 *  browser puts a plain box on whole dots, and a moved one between them, where
 *  it blurs. */
export function show(box: HTMLElement, picture: HTMLElement, rotation: Rotation): void {
  const { width, height } = sizeOf(picture)
  const { shape, across } = fitted(width, height, rotation)
  const down = across * (height / width) * shape
  box.style.aspectRatio = String(shape)
  picture.style.width = `${across * 100}%`
  picture.style.left = `${(1 - across) * 50}%`
  picture.style.top = `${(1 - down) * 50}%`
  picture.style.transform = rotation === 0 ? '' : `rotate(${rotation}deg)`
  box.replaceChildren(picture)
}

/** The share of its dots that a canvas can be shown with and lose nothing. */
const NEARLY_ALL = 0.9

function copyOf(canvas: HTMLCanvasElement): OffscreenCanvas {
  const copy = new OffscreenCanvas(canvas.width, canvas.height)
  copy.getContext('2d')?.drawImage(canvas, 0, 0)
  return copy
}

/** Give each page as many dots as the screen shows it with. A browser that has
 *  to shrink a canvas by much skips dots, and small text and thin lines go
 *  missing. */
export function sharpen(pictures: readonly HTMLCanvasElement[]): void {
  // All are measured before any is changed, so the page is laid out once.
  const widths = pictures.map((picture) => parseFloat(getComputedStyle(picture).width) * devicePixelRatio)
  pictures.forEach((picture, index) => {
    const kept = drawings.get(picture)
    const width = Math.min(Math.round(widths[index] ?? 0), (kept ?? picture).width)
    // A sharp screen has room for nearly all of the drawing, and shows it as it
    // is. That saves the memory of a second copy.
    if (kept === undefined && width > picture.width * NEARLY_ALL) return
    if (!(width > 0) || width === picture.width) return
    const drawing = kept ?? copyOf(picture)
    drawings.set(picture, drawing)
    const height = Math.round((width * drawing.height) / drawing.width)
    // Halving takes every dot along. So: to the nearest size that is some
    // halvings away, and then halve.
    const halvings = Math.max(1, Math.round(Math.log2(drawing.width / width)))
    let scale = 2 ** halvings
    const scratch = new OffscreenCanvas(width * scale, height * scale)
    const context = scratch.getContext('2d')
    if (context === null) return
    context.drawImage(drawing, 0, 0, scratch.width, scratch.height)
    for (; scale > 1; scale /= 2) {
      context.drawImage(scratch, 0, 0, width * scale, height * scale, 0, 0, (width * scale) / 2, (height * scale) / 2)
    }
    picture.width = width
    picture.height = height
    picture.getContext('2d')?.drawImage(scratch, 0, 0)
  })
}
