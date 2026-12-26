import {
  decodePDFRawStream, PDFBool, PDFDocument, PDFHexString, PDFName, PDFRawStream, type PDFForm, type PDFPage,
} from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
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

/** A form that somebody filled in with a program that stores the answers only.
 *  It asks the reader to draw them, for what is drawn in the file is out of
 *  date. `drawn` is what the file still shows. */
async function filledForm(fill: (form: PDFForm, page: PDFPage) => void, drawn = ''): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf([[300, 400]]))
  const form = doc.getForm()
  fill(form, doc.getPage(0))
  form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
  for (const widget of form.getFields().flatMap((field) => field.acroField.getWidgets())) {
    const text = drawn === '' ? '/Tx BMC EMC' : `/Tx BMC BT /F 12 Tf 2 9 Td (${drawn}) Tj ET EMC`
    widget.setNormalAppearance(doc.context.register(doc.context.stream(text, {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 30], Resources: { Font: { F: form.getDefaultFont().ref } },
    })))
  }
  return doc.save({ updateFieldAppearances: false })
}

/** Every letter that is drawn on the first page, fields included. */
async function lettersOn(bytes: Uint8Array): Promise<string> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const { fnArray, argsArray } = await (await doc.getPage(1)).getOperatorList()
  return fnArray.flatMap((fn, index) => (fn === OPS.showText
    ? (argsArray[index] as [Array<{ unicode?: string } | number>])[0].map((glyph) => (typeof glyph === 'number' ? '' : glyph.unicode ?? ''))
    : [])).join('')
}

async function exported(bytes: Uint8Array): Promise<Uint8Array> {
  return exportPdf(addSource(emptyAssembly(), await loadOrThrow(bytes, 'form.pdf')))
}

const PLACE = { x: 20, y: 40, width: 200, height: 30 }

function textField(form: PDFForm, page: PDFPage, value: string) {
  const field = form.createTextField('name')
  field.addToPage(page, PLACE)
  field.acroField.setValue(PDFHexString.fromText(value))
  return field
}

it('draws the answers of a form that leaves it to the reader', async () => {
  const letters = await lettersOn(await exported(await filledForm((form, page) => {
    textField(form, page, 'Runa Hansen')
  }, 'Before')))
  expect(letters).toContain('Runa Hansen')
  expect(letters).not.toContain('Before')
})

it('clears a field that was emptied, as the reader does', async () => {
  const letters = await lettersOn(await exported(await filledForm((form, page) => { textField(form, page, '') }, 'Before')))
  expect(letters).not.toContain('Before')
})

it.each(['createDropdown', 'createOptionList'] as const)('writes the name of a choice, and not its code (%s)', async (create) => {
  const letters = await lettersOn(await exported(await filledForm((form, page) => {
    const field = form[create]('land')
    field.addToPage(page, PLACE)
    field.acroField.dict.set(PDFName.of('Opt'), form.doc.context.obj([
      [PDFHexString.fromText('200'), PDFHexString.fromText('Norway')],
    ]))
    field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('200'))
  })))
  expect(letters).toContain('Norway')
  expect(letters).not.toContain('200')
})

it('keeps what is drawn when the answer has letters that cannot be drawn here', async () => {
  const file = await filledForm((form, page) => { textField(form, page, '字') }, 'As it was')
  expect(await lettersOn(await exported(file))).toContain('As it was')
  const blank = await filledForm((form, page) => { textField(form, page, '字') })
  await expect(exported(blank)).rejects.toThrow(/“name” holds text that cannot be drawn/)
})

it('never writes out a password', async () => {
  const letters = await lettersOn(await exported(await filledForm((form, page) => {
    textField(form, page, 'open sesame').enablePassword()
  })))
  expect(letters).not.toContain('sesame')
})

it('keeps the frame of a field that does not say how wide it is', async () => {
  const out = await PDFDocument.load(await exported(await filledForm((form, page) => {
    const field = textField(form, page, 'Runa')
    for (const { dict } of field.acroField.getWidgets()) {
      dict.delete(PDFName.of('BS'))
      dict.set(PDFName.of('MK'), form.doc.context.obj({ BC: [0, 0, 1] }))
    }
  })))
  const drawn = out.context.enumerateIndirectObjects().flatMap(([, object]) => (
    object instanceof PDFRawStream ? [new TextDecoder().decode(decodePDFRawStream(object).decode())] : []))
  expect(drawn.find((program) => program.includes('0 0 1 RG'))).toMatch(/^1 w$/m)
})
