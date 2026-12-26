/** Forms whose answers are stored and not drawn, and what is drawn of them. */
import { PDFBool, PDFDocument, PDFName, PDFHexString, type PDFForm, type PDFPage } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { makePdf } from './helpers'

/** A form that somebody filled in with a program that stores the answers only.
 *  It asks the reader to draw them, for what is drawn in the file is out of
 *  date. `drawn` is what the file still shows. */
export async function filledForm(fill: (form: PDFForm, page: PDFPage) => void, drawn = ''): Promise<Uint8Array> {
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

/** Every letter that is drawn on a page, fields included. */
export async function lettersOn(bytes: Uint8Array, page = 1): Promise<string> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const { fnArray, argsArray } = await (await doc.getPage(page)).getOperatorList()
  return fnArray.flatMap((fn, index) => (fn === OPS.showText
    ? (argsArray[index] as [Array<{ unicode?: string } | number>])[0].map((glyph) => (typeof glyph === 'number' ? '' : glyph.unicode ?? ''))
    : [])).join('')
}

export const PLACE = { x: 20, y: 40, width: 200, height: 30 }

export function textField(form: PDFForm, page: PDFPage, value: string) {
  const field = form.createTextField('name')
  field.addToPage(page, PLACE)
  field.acroField.setValue(PDFHexString.fromText(value))
  return field
}
