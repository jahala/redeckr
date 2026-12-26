import { readFile } from 'node:fs/promises'
import { decodePDFRawStream, PDFDocument, PDFHexString, PDFName, PDFRawStream } from 'pdf-lib'
import { expect, it } from 'vitest'
import { addSource, deletePage, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { embedTrueType } from '../src/form-letters/truetype'
import { filledForm, lettersOn, PLACE, textField } from './form-files'
import { loadOrThrow, makePdf } from './helpers'

const NOTO_SANS = new URL('../node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf', import.meta.url)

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

async function exported(bytes: Uint8Array): Promise<Uint8Array> {
  return exportPdf(addSource(emptyAssembly(), await loadOrThrow(bytes, 'form.pdf')), undefined, async (document) => (
    embedTrueType(document, new Uint8Array(await readFile(NOTO_SANS)), 'NotoSans-Regular')))
}

it.each(['Łódź, Çağrı Şişli', 'Αθήνα, Ελλάδα', 'Київ, Їжак', 'Nguyễn Thị Ánh', 'e\u0301te\u0301'])('draws %s', async (answer) => {
  const pdf = await exported(await filledForm((form, page) => { textField(form, page, answer) }))
  expect(await lettersOn(pdf)).toContain(answer.normalize('NFC'))
  expect(pdf.length, 'only the letters that are used come along').toBeLessThan(60_000)
})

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
