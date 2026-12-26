import type { PDFArray, PDFDict, PDFDocument, PDFObject, PDFRef } from 'pdf-lib'
import type { PdfLib } from './pdf-lib'

/** One bookmark of a file, read out of it. Nothing here points into the file,
 *  so a title that is left out cannot come along with something else. */
export type Chapter = {
  readonly title: string
  /** The page it leads to, from 0, and how that page is shown. */
  readonly target: { readonly pageIndex: number; readonly view: readonly PDFObject[] } | null
  readonly open: boolean
  /** Its colour, and whether it is bold or italic. */
  readonly looks: Readonly<Record<string, readonly number[] | number>>
  readonly under: readonly Chapter[]
}

/** Where the pages of one file are in the new one, by their place in the old. */
export type Places = ReadonlyMap<number, { readonly position: number; readonly ref: PDFRef }>

/** Read the bookmarks of a document. Do it before its pages are copied, for
 *  that empties the pages nobody wants (src/core/copy-pages.ts). */
export function readOutline(lib: PdfLib, donor: PDFDocument): Chapter[] {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFNumber, PDFString, PDFHexString, PDFNull } = lib
  const get = (dict: PDFDict, key: string) => dict.lookup(PDFName.of(key))
  const pageIndexes = new Map(donor.getPages().map((page, index) => [page.ref, index]))
  const isText = (value: unknown) => value instanceof PDFString || value instanceof PDFHexString
  const named = namedPlaces(lib, donor)

  const targetOf = (item: PDFDict): Chapter['target'] => {
    const action = get(item, 'A')
    const leadsInside = action instanceof PDFDict && get(action, 'S') === PDFName.of('GoTo')
    let place = get(item, 'Dest') ?? (leadsInside ? get(action, 'D') : undefined)
    if (place instanceof PDFName || isText(place)) place = named(place as PDFObject)
    if (place instanceof PDFDict) place = get(place, 'D')
    if (!(place instanceof PDFArray) || place.size() === 0) return null
    const page = place.get(0)
    const pageIndex = page instanceof PDFRef ? pageIndexes.get(page)
      : page instanceof PDFNumber && page.asNumber() < pageIndexes.size ? page.asNumber() : undefined
    if (pageIndex === undefined) return null
    const view = Array.from({ length: place.size() - 1 }, (_, index) => (place as PDFArray).lookup(index + 1))
      .map((value) => (value instanceof PDFNumber || value instanceof PDFName ? value : PDFNull))
    return { pageIndex, view }
  }

  const looksOf = (item: PDFDict): Chapter['looks'] => {
    const [colour, style] = [get(item, 'C'), get(item, 'F')]
    const parts = colour instanceof PDFArray
      ? colour.asArray().flatMap((part) => (part instanceof PDFNumber ? [part.asNumber()] : [])) : []
    return {
      ...(parts.length === 3 ? { C: parts } : {}),
      ...(style instanceof PDFNumber ? { F: style.asNumber() } : {}),
    }
  }

  // A broken file can lead round in a circle.
  const seen = new Set<PDFDict>()
  const listUnder = (above: PDFDict): Chapter[] => {
    const chapters: Chapter[] = []
    let item = get(above, 'First')
    while (item instanceof PDFDict && !seen.has(item)) {
      seen.add(item)
      const [title, count] = [get(item, 'Title'), get(item, 'Count')]
      chapters.push({
        title: title instanceof PDFString || title instanceof PDFHexString ? title.decodeText() : '',
        target: targetOf(item),
        open: count instanceof PDFNumber && count.asNumber() > 0,
        looks: looksOf(item),
        under: listUnder(item),
      })
      item = get(item, 'Next')
    }
    return chapters
  }
  const top = get(donor.catalog, 'Outlines')
  return top instanceof PDFDict ? listUnder(top) : []
}

/** Look up a place that has a name. A file keeps them in a tree under strings,
 *  and an old one in a plain list. */
function namedPlaces(lib: PdfLib, donor: PDFDocument): (name: PDFObject) => PDFObject | undefined {
  const { PDFName, PDFDict, PDFArray, PDFString, PDFHexString } = lib
  const keyOf = (name: unknown) => (
    name instanceof PDFString || name instanceof PDFHexString ? name.asBytes().join() : undefined)
  const inTree = new Map<string, PDFObject | undefined>()
  const seen = new Set<PDFDict>()
  const walk = (node: unknown): void => {
    if (!(node instanceof PDFDict) || seen.has(node)) return
    seen.add(node)
    const [names, kids] = [node.lookup(PDFName.of('Names')), node.lookup(PDFName.of('Kids'))]
    if (names instanceof PDFArray) {
      for (let index = 0; index + 1 < names.size(); index += 2) {
        const key = keyOf(names.lookup(index))
        if (key !== undefined) inTree.set(key, names.lookup(index + 1))
      }
    }
    if (kids instanceof PDFArray) for (let index = 0; index < kids.size(); index += 1) walk(kids.lookup(index))
  }
  const all = donor.catalog.lookup(PDFName.of('Names'))
  if (all instanceof PDFDict) walk(all.lookup(PDFName.of('Dests')))
  const list = donor.catalog.lookup(PDFName.of('Dests'))
  return (name) => {
    if (name instanceof PDFName) return list instanceof PDFDict ? list.lookup(name) : undefined
    return inTree.get(keyOf(name) ?? '')
  }
}

/** A bookmark that stays, and where in the new file it belongs. */
type Kept = {
  readonly chapter: Chapter
  readonly position: number
  readonly dest: { readonly ref: PDFRef; readonly view: readonly PDFObject[] } | null
  readonly under: readonly Kept[]
}

const byPosition = (all: readonly Kept[]) => all.toSorted((one, other) => one.position - other.position)

/** Those whose page is in the new file. Where one goes, those under it move up
 *  to its place. A heading that leads nowhere stays while something is under it. */
function keep(chapters: readonly Chapter[], places: Places, asBefore: boolean): Kept[] {
  const kept = chapters.flatMap((chapter): Kept[] => {
    const under = keep(chapter.under, places, asBefore)
    const place = chapter.target === null ? undefined : places.get(chapter.target.pageIndex)
    if (chapter.target !== null && place !== undefined) {
      return [{ chapter, position: place.position, dest: { ref: place.ref, view: chapter.target.view }, under }]
    }
    const [first] = under
    return chapter.target === null && first !== undefined
      ? [{ chapter, position: first.position, dest: null, under }] : under
  })
  if (!asBefore) return byPosition(kept)
  // Nobody moved the pages of this file, so its list stays as its author made
  // it, also where it does not follow the pages, as an index does not.
  let furthest = 0
  return kept.map((one) => {
    furthest = Math.max(furthest, one.position)
    return { ...one, position: furthest }
  })
}

/** Write one list with the bookmarks of all files, in the order of the pages. */
export function writeOutline(
  lib: PdfLib,
  output: PDFDocument,
  files: readonly { readonly chapters: readonly Chapter[]; readonly places: Places }[],
): void {
  const { PDFName, PDFHexString } = lib
  const { context } = output
  const kept = byPosition(files.flatMap(({ chapters, places }) => {
    const positions = [...places].toSorted(([one], [other]) => one - other).map(([, place]) => place.position)
    const asBefore = positions.every((position, index) => index === 0 || position > (positions[index - 1] as number))
    return keep(chapters, places, asBefore)
  }))
  if (kept.length === 0) return

  /** Writes a list into the entry above it, and says how many lines it shows. */
  const write = (all: readonly Kept[], above: PDFDict, aboveRef: PDFRef): number => {
    const refs = all.map(() => context.nextRef())
    const lines = all.map(({ chapter, dest, under }, index) => {
      const item = context.obj({
        Title: PDFHexString.fromText(chapter.title),
        Parent: aboveRef,
        ...(dest === null ? {} : { Dest: [dest.ref, ...dest.view] }),
        ...(chapter.looks as Record<string, number[] | number>),
      })
      const [before, after] = [refs[index - 1], refs[index + 1]]
      if (before !== undefined) item.set(PDFName.of('Prev'), before)
      if (after !== undefined) item.set(PDFName.of('Next'), after)
      const ref = refs[index] as PDFRef
      context.assign(ref, item)
      if (under.length === 0) return 1
      const shown = write(under, item, ref)
      item.set(PDFName.of('Count'), context.obj(chapter.open ? shown : -shown))
      return chapter.open ? 1 + shown : 1
    })
    above.set(PDFName.of('First'), refs[0] as PDFRef)
    above.set(PDFName.of('Last'), refs.at(-1) as PDFRef)
    return lines.reduce((sum, count) => sum + count, 0)
  }
  const top = context.obj({ Type: 'Outlines' })
  const topRef = context.register(top)
  top.set(PDFName.of('Count'), context.obj(write(kept, top, topRef)))
  output.catalog.set(PDFName.of('Outlines'), topRef)
}
