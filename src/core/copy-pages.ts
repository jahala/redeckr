import type { PDFDict, PDFDocument, PDFObjectCopier, PDFPage, PDFPageLeaf, PDFRef } from 'pdf-lib'
import type { PdfLib } from './pdf-lib'
import { placeFinder } from './places'

/** What a form field on a page may have written on a node above it. */
const INHERITED_BY_FIELDS = ['FT', 'Ff', 'V', 'DV', 'DA', 'Q', 'MaxLen', 'Opt']

/** Copy pages from one document into another, and nothing else with them.
 *
 *  A copy follows everything a page points at. Links point at other pages, and
 *  a form field points at the tree of all fields, so a plain copy takes along
 *  pages that somebody removed. Here every page that is not wanted is emptied
 *  first. The donor is changed by this: pass a document parsed for the purpose.
 *
 *  Pages are copied by reference, so a link from one wanted page to another
 *  leads to the copy in the new document, and one to an unwanted page nowhere.
 *  The copies are returned in the order asked for; the caller adds them. `lib`
 *  is a parameter because pdf-lib arrives on demand (src/core/pdf-lib.ts). */
export async function copyPagesInto(
  lib: PdfLib,
  output: PDFDocument,
  donor: PDFDocument,
  wanted: readonly number[],
): Promise<PDFPage[]> {
  const pages = donor.getPages()
  const chosen = wanted.map((index) => pages[index] as PDFPage)
  await drawBareFields(lib, donor, chosen)
  linkToPages(lib, donor, pages, chosen)
  emptyTheRest(lib, donor, pages, new Set(chosen.map((page) => page.ref)))

  const copier = lib.PDFObjectCopier.for(donor.context, output.context)
  const used = new Set<PDFRef>()
  const copies = chosen.map((page) => {
    let ref = copier.copy(page.ref)
    // A page that comes twice needs a page object of its own the second time.
    if (used.has(ref)) {
      ref = output.context.register(leafAt(lib, output, ref).clone(output.context))
    }
    used.add(ref)
    return lib.PDFPage.of(leafAt(lib, output, ref), ref, output)
  })
  carryLayers(lib, output, donor, copier)
  return copies
}

function leafAt(lib: PdfLib, document: PDFDocument, ref: PDFRef): PDFPageLeaf {
  const leaf = document.context.lookup(ref)
  if (!(leaf instanceof lib.PDFPageLeaf)) throw new TypeError(`object ${ref.objectNumber} is not a page`)
  return leaf
}

/** Have every link say the page it leads to. Many name it, and the list that
 *  explains the names does not travel with the pages. */
function linkToPages(lib: PdfLib, donor: PDFDocument, pages: readonly PDFPage[], chosen: readonly PDFPage[]): void {
  const placeOf = placeFinder(lib, donor)
  for (const annotation of new Set(chosen.flatMap(annotationsOf))) {
    const link = donor.context.lookup(annotation)
    if (!(link instanceof lib.PDFDict) || link.lookup(lib.PDFName.of('Subtype')) !== lib.PDFName.of('Link')) continue
    const found = placeOf(link)
    if (found === null) continue
    const { place: { pageIndex, view }, said } = found
    said.dict.set(lib.PDFName.of(said.key), donor.context.obj([(pages[pageIndex] as PDFPage).ref, ...view]))
  }
}

function emptyTheRest(
  lib: PdfLib,
  donor: PDFDocument,
  pages: readonly PDFPage[],
  kept: ReadonlySet<PDFRef>,
): void {
  const keptAnnotations = new Set(pages.filter((page) => kept.has(page.ref)).flatMap(annotationsOf))
  for (const annotation of keptAnnotations) {
    const dict = donor.context.lookup(annotation)
    if (dict instanceof lib.PDFDict) detachField(lib, dict)
  }
  for (const page of pages) {
    if (kept.has(page.ref)) continue
    for (const annotation of annotationsOf(page)) {
      if (annotation instanceof lib.PDFRef && !keptAnnotations.has(annotation)) {
        donor.context.assign(annotation, lib.PDFNull)
      }
    }
    donor.context.assign(page.ref, lib.PDFNull)
  }
}

/** Some programs store what was typed into a form and leave the drawing to the
 *  reader. The form itself does not travel with the pages, so a field like that
 *  would come out blank. Draw it first. */
async function drawBareFields(lib: PdfLib, donor: PDFDocument, chosen: readonly PDFPage[]): Promise<void> {
  if (!donor.catalog.has(lib.PDFName.of('AcroForm'))) return
  const onThem = new Set(chosen.flatMap(annotationsOf).map((annotation) => donor.context.lookup(annotation)))
  const form = donor.getForm()
  const bare = form.getFields().filter((field) => field.needsAppearancesUpdate()
    && field.acroField.getWidgets().some((widget) => onThem.has(widget.dict)))
  for (const field of bare) {
    try {
      field.defaultUpdateAppearances(form.getDefaultFont())
    } catch {
      throw new Error(`The form field “${field.getName()}” holds text that cannot be drawn here.`
        + ' Open the form in another program, print it to a PDF, and add that instead.')
    }
  }
  await donor.flush()
}

function annotationsOf(page: PDFPage) {
  return page.node.Annots()?.asArray() ?? []
}

/** Cut a form field on a page loose from the tree of all fields, after taking
 *  over what it inherits. What it looks like is stored in the field itself. */
function detachField(lib: PdfLib, annotation: PDFDict): void {
  const { PDFName, PDFDict } = lib
  if (annotation.get(PDFName.of('Subtype')) !== PDFName.of('Widget')) return
  const seen = new Set<PDFDict>()
  let above = annotation.lookup(PDFName.of('Parent'))
  while (above instanceof PDFDict && !seen.has(above)) {
    seen.add(above)
    for (const name of INHERITED_BY_FIELDS) {
      const key = PDFName.of(name)
      const value = above.get(key)
      if (value !== undefined && !annotation.has(key)) annotation.set(key, value)
    }
    above = above.lookup(PDFName.of('Parent'))
  }
  annotation.delete(PDFName.of('Parent'))
}

/** Take over which layers are switched off. A document says this once for all
 *  its pages, so a page copied alone would show every layer it has. */
function carryLayers(lib: PdfLib, output: PDFDocument, donor: PDFDocument, copier: PDFObjectCopier): void {
  const { PDFName, PDFDict, PDFArray, PDFRef } = lib
  const name = (text: string) => PDFName.of(text)
  const layersIn = (dict: PDFDict | undefined, key: string): PDFRef[] => {
    const list = dict?.lookup(name(key))
    return list instanceof PDFArray ? list.asArray().filter((entry) => entry instanceof PDFRef) : []
  }

  const theirs = donor.catalog.lookup(name('OCProperties'))
  if (!(theirs instanceof PDFDict)) return
  const settings = theirs.lookup(name('D'))
  const state = settings instanceof PDFDict ? settings : undefined
  const on = new Set(layersIn(state, 'ON'))
  const off = new Set(layersIn(state, 'OFF'))
  const offUnlessNamed = state?.lookup(name('BaseState')) === name('OFF')

  for (const layer of layersIn(theirs, 'OCGs')) {
    // A layer that no copied page uses gets a new number here. It is left out.
    const newest = output.context.largestObjectNumber
    const copy = copier.copy(layer)
    if (copy.objectNumber > newest) {
      output.context.delete(copy)
      continue
    }
    const ours = layerSettings(lib, output)
    ours.all.push(copy)
    ours.order.push(copy)
    if (off.has(layer) || (offUnlessNamed && !on.has(layer))) ours.off.push(copy)
  }
}

function layerSettings(lib: PdfLib, output: PDFDocument) {
  const { PDFName, PDFDict, PDFArray } = lib
  const key = PDFName.of('OCProperties')
  if (!output.catalog.has(key)) {
    output.catalog.set(key, output.context.obj({ OCGs: [], D: { OFF: [], Order: [] } }))
  }
  const properties = output.catalog.lookup(key, PDFDict)
  const state = properties.lookup(PDFName.of('D'), PDFDict)
  return {
    all: properties.lookup(PDFName.of('OCGs'), PDFArray),
    off: state.lookup(PDFName.of('OFF'), PDFArray),
    order: state.lookup(PDFName.of('Order'), PDFArray),
  }
}
