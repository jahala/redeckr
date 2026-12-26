import type { PDFDocument, PDFField, PDFObject, PDFWidgetAnnotation } from 'pdf-lib'
import type { PdfLib } from './pdf-lib'

/** Have the form fields on some pages show what they hold. `onThem` says which
 *  fields are on the pages.
 *
 *  Some programs store what was typed into a form and leave the drawing to the
 *  reader. Either there is none, or the form says that what is there is out of
 *  date. The form does not travel with the pages, so such a field would come out
 *  blank, or with an old answer. Draw it first. */
export async function drawFields(
  lib: PdfLib,
  donor: PDFDocument,
  onThem: (widget: PDFWidgetAnnotation) => boolean,
): Promise<void> {
  const { PDFName, PDFBool, PDFDict, PDFTextField, PDFDropdown, PDFOptionList } = lib
  const settings = donor.catalog.lookup(PDFName.of('AcroForm'))
  if (!(settings instanceof PDFDict)) return
  const outOfDate = settings.lookup(PDFName.of('NeedAppearances')) === PDFBool.True
  const form = donor.getForm()

  for (const field of form.getFields()) {
    const widgets = field.acroField.getWidgets()
    if (!widgets.some(onThem)) continue
    // Nobody is to read a password on a page.
    if (field instanceof PDFTextField && field.isPassword()) continue
    const holdsWords = field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList
    const showsWords = widgets.some((widget) => drawsText(lib, widget))
    const stale = outOfDate && holdsWords && (showsWords || field.acroField.dict.lookup(PDFName.of('V')) !== undefined)
    if (!stale && !field.needsAppearancesUpdate()) continue

    const before = widgets.map((widget) => widget.dict.get(PDFName.of('AP')))
    for (const widget of widgets) giveFrameItsWidth(lib, widget)
    if (field instanceof PDFDropdown || field instanceof PDFOptionList) nameTheChoice(lib, field)
    try {
      field.defaultUpdateAppearances(form.getDefaultFont())
    } catch {
      if (!showsWords) {
        throw new Error(`The form field “${field.getName()}” holds text that cannot be drawn here.`
          + ' Open the form in another program, print it to a PDF, and add that instead.')
      }
      // Most often the program that stored the answer drew it as well.
      for (const [index, widget] of widgets.entries()) {
        const looks = before[index]
        if (looks !== undefined) widget.dict.set(PDFName.of('AP'), looks)
      }
    }
  }
  await donor.flush()
}

function drawsText(lib: PdfLib, widget: PDFWidgetAnnotation): boolean {
  const looks = widget.getAppearances()?.normal
  if (!(looks instanceof lib.PDFRawStream)) return false
  let bytes: Uint8Array
  try {
    bytes = lib.decodePDFRawStream(looks).decode()
  } catch {
    // Packed in a way that pdf-lib cannot unpack. Something is drawn there.
    return true
  }
  return /[)>\]]\s*(?:Tj|TJ|'|")/.test(new TextDecoder('latin1').decode(bytes))
}

/** A choice may be stored as a code, with the name that people see beside it in
 *  the list. pdf-lib draws what is stored, so store the name. */
function nameTheChoice(lib: PdfLib, field: PDFField): void {
  const { acroField } = field
  if (!(acroField instanceof lib.PDFAcroChoice)) return
  const options = acroField.getOptions()
  const names: PDFObject[] = acroField.getValues().map((value) => {
    const option = options.find((each) => each.value.decodeText() === value.decodeText())
    return option?.display ?? option?.value ?? value
  })
  if (names.length > 0) acroField.dict.set(lib.PDFName.of('V'), names.length === 1 ? names[0] as PDFObject : field.doc.context.obj(names))
}

/** A frame without a width is one point wide. pdf-lib leaves it out. */
function giveFrameItsWidth(lib: PdfLib, { dict }: PDFWidgetAnnotation): void {
  const name = (text: string) => lib.PDFName.of(text)
  const looks = dict.lookup(name('MK'))
  if (!(looks instanceof lib.PDFDict) || !looks.has(name('BC')) || dict.has(name('BS')) || dict.has(name('Border'))) return
  dict.set(name('BS'), dict.context.obj({ W: 1 }))
}
