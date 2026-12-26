/** PDFs that are written a little wrong, and that readers open all the same. */
import { crc32 } from 'node:zlib'
import { PDFDocument, PDFName } from 'pdf-lib'
import { expect, it } from 'vitest'
import { addSource, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { loadSource } from '../src/core/load'
import { writeZip } from '../src/core/zip'
import { loadOrThrow, makePdf, pageSizesOf, pdfTextByPage } from './helpers'

const SIZES = [[300, 400], [310, 410], [320, 420]] as const

async function changed(change: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf(SIZES))
  change(doc)
  return doc.save()
}

async function throughTheApp(bytes: Uint8Array): Promise<Uint8Array> {
  return exportPdf(addSource(emptyAssembly(), await loadOrThrow(bytes, 'odd.pdf')))
}

it.each([
  ['a few lines before it begins', async () => {
    const lines = new TextEncoder().encode('Content-Type: application/pdf\r\n\r\n')
    const file = await makePdf(SIZES)
    const both = new Uint8Array(lines.length + file.length)
    both.set(lines)
    both.set(file, lines.length)
    return both
  }],
  ['a page that names the wrong object as the list it is in', () => changed((doc) => {
    doc.getPage(1).node.set(PDFName.of('Parent'), doc.context.register(doc.context.obj({ Producer: 'none' })))
  })],
  ['a page that does not say that it is one', () => changed((doc) => {
    doc.getPage(1).node.delete(PDFName.of('Type'))
  })],
])('a PDF with %s keeps all its pages', async (_, make) => {
  const file = await make()
  const exported = await throughTheApp(file)
  expect(await pageSizesOf(exported)).toEqual(SIZES)
  expect(await pdfTextByPage(exported)).toEqual(await pdfTextByPage(file))
})

it('a zip file that holds a PDF is not taken for one', async () => {
  const data = await makePdf(SIZES)
  const zip = writeZip([{ name: 'paper.pdf', method: 0, crc: crc32(data), size: data.length, data }])
  expect(await loadSource(zip, 'papers.zip')).toMatchObject({
    ok: false, error: { reason: expect.stringContaining('a kind of file this app cannot read') },
  })
})
