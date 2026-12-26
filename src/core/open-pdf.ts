import type { PDFDict, PDFDocument, PDFRef } from 'pdf-lib'
import type { PdfLib } from './pdf-lib'

/** Parse a PDF. A damaged object is an error here, and not something to leave
 *  out in silence. */
export async function openPdf(lib: PdfLib, bytes: Uint8Array): Promise<PDFDocument> {
  const document = await lib.PDFDocument.load(bytes, { throwOnInvalidObject: true })
  nameThePages(lib, document)
  return document
}

/** The pages of a file are those in its list of pages. pdf-lib goes by what an
 *  object calls itself instead: it leaves out a page that does not say it is
 *  one, and fails on a page that names the wrong list as its own. Readers show
 *  both. So write into each object what the list makes of it. */
function nameThePages(lib: PdfLib, document: PDFDocument): void {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFPageTree, PDFPageLeaf } = lib
  const { context, catalog } = document
  const seen = new Set<PDFRef>()

  const visit = (ref: unknown, listedIn: PDFRef | null): void => {
    if (!(ref instanceof PDFRef) || seen.has(ref)) return
    seen.add(ref)
    let node = context.lookup(ref)
    if (!(node instanceof PDFDict)) return
    const kids = node.lookup(PDFName.of('Kids'))
    const Kind = kids instanceof PDFArray ? PDFPageTree : PDFPageLeaf
    if (!(node instanceof Kind)) {
      // Something that calls itself another thing is not a page.
      if (node.has(PDFName.of('Type'))) return
      node = Kind.fromMapWithContext(node.asMap(), context) as PDFDict
      ;(node as PDFDict).set(PDFName.of('Type'), PDFName.of(kids instanceof PDFArray ? 'Pages' : 'Page'))
      context.assign(ref, node)
    }
    if (kids instanceof PDFArray) for (const kid of kids.asArray()) visit(kid, ref)
    if (listedIn !== null && !((node as PDFDict).lookup(PDFName.of('Parent')) instanceof PDFPageTree)) {
      (node as PDFDict).set(PDFName.of('Parent'), listedIn)
    }
  }
  visit(catalog.get(PDFName.of('Pages')), null)
}
