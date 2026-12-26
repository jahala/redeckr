import type { PDFArray, PDFDict, PDFDocument, PDFObject } from 'pdf-lib'
import type { PdfLib } from './pdf-lib'

/** Where a link or a bookmark leads: a page of the file, from 0, and how that
 *  page is shown. */
export type Place = { readonly pageIndex: number; readonly view: readonly PDFObject[] }

/** A place, and the entry of the file that says it. */
type Found = { readonly place: Place; readonly said: { readonly dict: PDFDict; readonly key: string } }

/** Find where the links and bookmarks of a document lead. They say it in four
 *  ways: with the page itself, with its number, or with a name that the file
 *  explains elsewhere, and each of these in an action or without one. The answer
 *  is null for one that leads out of the file or nowhere. */
export function placeFinder(lib: PdfLib, donor: PDFDocument): (item: PDFDict) => Found | null {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFNumber, PDFString, PDFHexString, PDFNull } = lib
  const get = (dict: PDFDict, key: string) => dict.lookup(PDFName.of(key))
  const pageIndexes = new Map(donor.getPages().map((page, index) => [page.ref, index]))
  const named = namedPlaces(lib, donor)

  const pageOf = (array: PDFArray): number | undefined => {
    if (array.size() === 0) return undefined
    const page = array.get(0)
    if (page instanceof PDFRef) return pageIndexes.get(page)
    if (!(page instanceof PDFNumber)) return undefined
    const index = page.asNumber()
    return Number.isInteger(index) && index >= 0 && index < pageIndexes.size ? index : undefined
  }

  return (item) => {
    const action = get(item, 'A')
    const said = item.has(PDFName.of('Dest')) ? { dict: item, key: 'Dest' }
      : action instanceof PDFDict && get(action, 'S') === PDFName.of('GoTo') ? { dict: action, key: 'D' } : null
    if (said === null) return null
    let where = get(said.dict, said.key)
    if (where instanceof PDFName || where instanceof PDFString || where instanceof PDFHexString) where = named(where)
    if (where instanceof PDFDict) where = get(where, 'D')
    if (!(where instanceof PDFArray)) return null
    const pageIndex = pageOf(where)
    if (pageIndex === undefined) return null
    const view = Array.from({ length: where.size() - 1 }, (_, index) => (where as PDFArray).lookup(index + 1))
      .map((value) => (value instanceof PDFNumber || value instanceof PDFName ? value : PDFNull))
    return { place: { pageIndex, view }, said }
  }
}

/** Look up a place that has a name. A file keeps them in a tree under strings,
 *  and an old one in a plain list. One name may be written in two encodings, so
 *  a name that is not there byte for byte is looked up by the text it spells. */
function namedPlaces(lib: PdfLib, donor: PDFDocument): (name: PDFObject) => PDFObject | undefined {
  const { PDFName, PDFDict, PDFArray, PDFString, PDFHexString } = lib
  const byBytes = new Map<string, PDFObject | undefined>()
  const byText = new Map<string, PDFObject | undefined>()
  const seen = new Set<PDFDict>()
  const walk = (node: unknown): void => {
    if (!(node instanceof PDFDict) || seen.has(node)) return
    seen.add(node)
    const [names, kids] = [node.lookup(PDFName.of('Names')), node.lookup(PDFName.of('Kids'))]
    if (names instanceof PDFArray) {
      for (let index = 0; index + 1 < names.size(); index += 2) {
        const name = names.lookup(index)
        if (!(name instanceof PDFString || name instanceof PDFHexString)) continue
        byBytes.set(name.asBytes().join(), names.lookup(index + 1))
        byText.set(name.decodeText(), names.lookup(index + 1))
      }
    }
    if (kids instanceof PDFArray) for (let index = 0; index < kids.size(); index += 1) walk(kids.lookup(index))
  }
  const all = donor.catalog.lookup(PDFName.of('Names'))
  if (all instanceof PDFDict) walk(all.lookup(PDFName.of('Dests')))
  const list = donor.catalog.lookup(PDFName.of('Dests'))
  return (name) => {
    if (name instanceof PDFName) return list instanceof PDFDict ? list.lookup(name) : undefined
    if (!(name instanceof PDFString || name instanceof PDFHexString)) return undefined
    return byBytes.get(name.asBytes().join()) ?? byText.get(name.decodeText())
  }
}
