/** A layer that is switched off in the file stays switched off in the pack.
 *
 *  Which layers show is written in the document and not on the page, so a copy
 *  of the page alone shows all of them: internal notes, a draft stamp, the
 *  other language. */
import { PDFDocument, PDFName, PDFString, type PDFRef } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it } from 'vitest'
import { addSource, deletePage, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { holdsText, loadOrThrow, makePdf } from './helpers'

/** A PDF with one page per layer. `state` is the document's own setting. */
async function layered(names: readonly string[], state: (layers: PDFRef[]) => object): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf(names.map(() => [300, 400] as const)))
  const layers = names.map((name, index) => {
    const layer = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of(name) }))
    const page = doc.getPage(index).node
    page.normalize()
    page.Resources()?.set(PDFName.of('Properties'), doc.context.obj({ L: layer }))
    return layer
  })
  doc.catalog.set(PDFName.of('OCProperties'), doc.context.obj({ OCGs: layers, D: doc.context.obj(state(layers) as never) }))
  return doc.save()
}

/** Which layers a reader sees when the file is opened, by name. */
async function shown(bytes: Uint8Array): Promise<Record<string, boolean>> {
  const config = await (await getDocument({ data: bytes.slice() }).promise).getOptionalContentConfig()
  const groups = config.getGroups() as Record<string, { name: string }> | null
  return Object.fromEntries(Object.entries(groups ?? {}).map(
    ([id, { name }]) => [name, config.isVisible({ type: 'OCG', id })],
  ))
}

it('keeps what every file says about its layers', async () => {
  const off = await loadOrThrow(await layered(['drawing', 'notes'], ([, notes]) => ({ OFF: [notes] })), 'a.pdf')
  const only = await loadOrThrow(await layered(['norsk', 'english'], ([norsk]) => ({ BaseState: 'OFF', ON: [norsk] })), 'b.pdf')
  const exported = await exportPdf(addSource(addSource(emptyAssembly(), off), only))
  expect(await shown(exported)).toEqual({ drawing: true, notes: false, norsk: true, english: false })
})

it('leaves out the name of a layer that was only on a removed page', async () => {
  const source = await loadOrThrow(await layered(['drawing', 'notes'], ([, notes]) => ({ OFF: [notes] })), 'a.pdf')
  const assembly = addSource(emptyAssembly(), source)
  const exported = await exportPdf({ ...assembly, pages: deletePage(assembly.pages, 1) })
  expect(await shown(exported)).toEqual({ drawing: true })
  expect(await holdsText(exported, 'notes')).toBe(false)
})
