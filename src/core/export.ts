import type { PDFPage, PDFRef } from 'pdf-lib'
import { copyPagesInto } from './copy-pages'
import type { FormLetters } from './draw-fields'
import { addImagePage, embedImage, type EmbeddedImage } from './image-page'
import { openPdf } from './open-pdf'
import { readOutline, writeOutline, type Chapter } from './outline'
import { pdfLib } from './pdf-lib'
import type { Assembly, PageRef, Source } from './types'

function sourceOf(assembly: Assembly, ref: PageRef): Source {
  const source = assembly.sources.get(ref.sourceId)
  if (source === undefined) {
    throw new RangeError(`page references unknown source ${ref.sourceId}`)
  }
  if (ref.pageIndex < 0 || ref.pageIndex >= source.pageCount) {
    throw new RangeError(
      `page ${ref.pageIndex} is outside “${source.name}” (0..${source.pageCount - 1})`,
    )
  }
  return source
}

/** `degrees` is passed in rather than imported: pdf-lib arrives asynchronously
 *  (src/core/pdf-lib.ts), and the dependency travelling as an argument is what
 *  keeps this helper free of the import. */
function applyExtraRotation(
  page: PDFPage,
  ref: PageRef,
  degrees: (angle: number) => ReturnType<typeof import('pdf-lib').degrees>,
): void {
  if (ref.rotation === 0) return
  page.setRotation(degrees((page.getRotation().angle + ref.rotation) % 360))
}

/** Assemble the visible page sequence into one PDF, losslessly.
 *
 *  PDF pages are copied as original page objects, never re-rendered
 *  (src/core/copy-pages.ts); images are embedded as they are and get a page
 *  each (src/core/image-page.ts). The sequence in `assembly.pages` is the file order —
 *  there is no other ordering anywhere. The bookmarks the files came with
 *  follow their pages (src/core/outline.ts).
 *
 *  `onProgress` is told how many pages have been taken over, after each file.
 *  The work goes on when it returns, so it can give a browser time to draw.
 *  `letters` is asked for when a form has an answer that pdf-lib cannot write. */
export async function exportPdf(
  assembly: Assembly,
  onProgress: (done: number) => Promise<void> = async () => {},
  letters?: FormLetters,
): Promise<Uint8Array> {
  const lib = await pdfLib()
  const { PDFDocument, degrees } = lib
  const output = await PDFDocument.create()

  // Take each source over once, with all its referenced pages in one batch:
  // page-at-a-time copying re-walks shared resources per page.
  const images = new Map<string, EmbeddedImage>()
  const copiesBySource = new Map<string, PDFPage[]>()
  const outlines = new Map<string, { chapters: Chapter[]; places: Map<number, { position: number; ref: PDFRef }> }>()
  let done = 0
  for (const source of new Set(assembly.pages.map((ref) => sourceOf(assembly, ref)))) {
    const indices = assembly.pages
      .filter((ref) => ref.sourceId === source.id)
      .map((ref) => ref.pageIndex)
    if (source.kind === 'pdf') {
      const document = await openPdf(lib, source.bytes)
      outlines.set(source.id, { chapters: readOutline(lib, document), places: new Map() })
      copiesBySource.set(source.id, await copyPagesInto(lib, output, document, indices, letters))
    } else {
      images.set(source.id, await embedImage(lib, output, source))
    }
    done += indices.length
    await onProgress(done)
  }

  const cursors = new Map<string, number>()
  for (const [position, ref] of assembly.pages.entries()) {
    const image = images.get(ref.sourceId)
    if (image !== undefined) {
      applyExtraRotation(addImagePage(lib, output, image), ref, degrees)
      continue
    }
    const cursor = cursors.get(ref.sourceId) ?? 0
    cursors.set(ref.sourceId, cursor + 1)
    const copied = (copiesBySource.get(ref.sourceId) as PDFPage[])[cursor] as PDFPage
    applyExtraRotation(copied, ref, degrees)
    output.addPage(copied)
    // A bookmark leads to the first of a page that is there twice.
    const places = outlines.get(ref.sourceId)?.places
    if (places?.has(ref.pageIndex) === false) places.set(ref.pageIndex, { position, ref: copied.ref })
  }
  writeOutline(lib, output, [...outlines.values()])

  return output.save()
}
