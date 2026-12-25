import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { expect, it } from 'vitest'
import { addSource, deletePage, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { loadOrThrow, makePdf } from './helpers'

/** Two pages. The second has a field with text and no drawing of it. */
async function bareForm(text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf([[300, 400], [300, 400]]))
  const field = doc.getForm().createTextField('name')
  field.addToPage(doc.getPage(1), { x: 20, y: 40, width: 200, height: 30 })
  for (const widget of field.acroField.getWidgets()) widget.dict.delete(PDFName.of('AP'))
  field.acroField.setValue(PDFHexString.fromText(text))
  return doc.save({ updateFieldAppearances: false })
}

it('stops and says why when what was typed in a form cannot be drawn', async () => {
  const assembly = addSource(emptyAssembly(), await loadOrThrow(await bareForm('字'), 'form.pdf'))
  await expect(exportPdf(assembly)).rejects.toThrow(/“name” holds text that cannot be drawn/)
  // Nothing is lost when the page with the field is not in the pack.
  await expect(exportPdf({ ...assembly, pages: deletePage(assembly.pages, 1) })).resolves.toBeInstanceOf(Uint8Array)
})
