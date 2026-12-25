/** A page that was taken out is out of the file, and not only out of sight.
 *
 *  A PDF page can point at other pages: a table of contents links to them, and
 *  a form is one tree of fields across all of them. Copying a page copies what
 *  it points at. So the exported file is searched whole, unpacked, and not only
 *  the pages it shows. */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib'
import { expect, it } from 'vitest'
import { addSource, deletePage, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { holdsText, loadOrThrow, makePdf } from './helpers'

const SECRET = 'severance 98765'

/** Three pages, the last of which holds the secret. */
async function report(): Promise<PDFDocument> {
  const doc = await PDFDocument.load(await makePdf([[300, 400], [310, 410], [320, 420]]))
  doc.getPage(2).drawText(SECRET, { x: 20, y: 60, size: 12 })
  return doc
}

/** Put a link on page `from` that goes to page `to`. */
function link(doc: PDFDocument, from: number, to: number): void {
  const annotation = doc.context.register(doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [10, 10, 100, 30],
    Dest: [doc.getPage(to).ref, 'Fit'],
  }))
  doc.getPage(from).node.addAnnot(annotation)
}

async function exportWithout(doc: PDFDocument, ...removed: number[]): Promise<Uint8Array> {
  const assembly = addSource(emptyAssembly(), await loadOrThrow(await doc.save(), 'report.pdf'))
  const pages = removed.sort((a, b) => b - a).reduce(deletePage, assembly.pages)
  return exportPdf({ ...assembly, pages })
}

/** The page numbers that the links of a page lead to; null for nowhere. */
async function linksOf(bytes: Uint8Array, index: number): Promise<Array<number | null>> {
  const doc = await PDFDocument.load(bytes)
  const annotations = doc.getPage(index).node.Annots()?.asArray() ?? []
  return annotations.map((annotation) => {
    const target = doc.context.lookup(annotation, PDFDict).lookup(PDFName.of('Dest'), PDFArray).get(0)
    const at = doc.getPages().findIndex((page) => page.ref === target)
    return target instanceof PDFRef && at !== -1 ? at : null
  })
}

it('the search finds text that is there', async () => {
  expect(await holdsText(await exportWithout(await report()), SECRET)).toBe(true)
})

it('a link to a removed page does not carry that page along', async () => {
  const doc = await report()
  link(doc, 0, 2)
  const exported = await exportWithout(doc, 2)
  expect((await PDFDocument.load(exported)).getPageCount()).toBe(2)
  expect(await holdsText(exported, SECRET)).toBe(false)
})

it('a form does not carry along what was filled in on a removed page', async () => {
  const doc = await report()
  const form = doc.getForm()
  form.createTextField('person.name').addToPage(doc.getPage(0), { x: 10, y: 100, width: 200, height: 20 })
  form.getTextField('person.name').setText('Kari')
  form.createTextField('person.salary').addToPage(doc.getPage(1), { x: 10, y: 100, width: 200, height: 20 })
  form.getTextField('person.salary').setText('salary 445566')

  const exported = await exportWithout(doc, 1, 2)
  expect(await holdsText(exported, 'Kari'), 'the field that was kept').toBe(true)
  expect(await holdsText(exported, 'salary 445566')).toBe(false)
  expect(await holdsText(exported, SECRET)).toBe(false)
})

it('a link between two kept pages goes to the page in the new file', async () => {
  const doc = await report()
  link(doc, 0, 2)
  link(doc, 2, 0)
  const exported = await exportWithout(doc, 1)
  expect(await linksOf(exported, 0)).toEqual([1])
  expect(await linksOf(exported, 1)).toEqual([0])
})

it('the same page twice in the pack is two pages, each with its own turn', async () => {
  const assembly = addSource(emptyAssembly(), await loadOrThrow(await makePdf([[300, 400]]), 'one.pdf'))
  const [page] = assembly.pages
  if (page === undefined) throw new Error('expected a page')
  const exported = await PDFDocument.load(await exportPdf({ ...assembly, pages: [page, { ...page, rotation: 90 }] }))
  expect(exported.getPages().map((copy) => copy.getRotation().angle)).toEqual([0, 90])
})
