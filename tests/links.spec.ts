/** The links of a contents page that name the place they lead to, as those of
 *  LaTeX do. The names are kept in the file, apart from its pages. They are read
 *  back with pdf.js, as a reader follows them. */
import { PDFDocument, PDFHexString, PDFName, PDFString, type PDFObject } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it } from 'vitest'
import { addSource, deletePage, emptyAssembly, movePage } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import type { Assembly } from '../src/core/types'
import { holdsText, loadOrThrow, makePdf } from './helpers'

type Way = 'by name' | 'by name, as an action' | 'by an old name' | 'by number'

/** Three pages. The first has a link to each of the others. */
async function contents(way: Way): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf([[300, 400], [300, 400], [300, 400]]))
  const { context, catalog } = doc
  const names: PDFObject[] = []
  const old = context.obj({})
  for (const page of [1, 2]) {
    const name = `chapter.salaries${page}`
    const place = context.obj([doc.getPage(page).ref, 'XYZ', 20, 380, null])
    names.push(PDFString.of(name), context.obj({ D: place }))
    old.set(PDFName.of(name), place)
    const lead: Record<Way, Record<string, PDFObject>> = {
      'by name': { Dest: PDFHexString.fromText(name) },
      'by name, as an action': { A: context.obj({ S: 'GoTo', D: PDFString.of(name) }) },
      'by an old name': { Dest: PDFName.of(name) },
      'by number': { Dest: context.obj([page, 'Fit']) },
    }
    doc.getPage(0).node.addAnnot(context.register(context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [10, 40 * page, 100, 40 * page + 20], ...lead[way],
    })))
  }
  if (way === 'by an old name') catalog.set(PDFName.of('Dests'), old)
  else catalog.set(PDFName.of('Names'), context.obj({ Dests: { Names: names } }))
  return doc.save()
}

/** The pages, from 0, that the links on a page lead to; null for nowhere. */
async function linksOn(bytes: Uint8Array, index: number): Promise<Array<number | null>> {
  const doc = await getDocument({ data: bytes.slice() }).promise
  const annotations = await (await doc.getPage(index + 1)).getAnnotations() as Array<{ dest?: string | unknown[] | null }>
  return Promise.all(annotations.map(async ({ dest }) => {
    const place = typeof dest === 'string' ? await doc.getDestination(dest) : dest
    const page: unknown = place?.[0]
    if (typeof page === 'number') return page
    return page === null || page === undefined ? null
      : doc.getPageIndex(page as Parameters<typeof doc.getPageIndex>[0]).catch(() => null)
  }))
}

async function board(...files: readonly Uint8Array[]): Promise<Assembly> {
  let assembly = emptyAssembly()
  for (const [index, bytes] of files.entries()) assembly = addSource(assembly, await loadOrThrow(bytes, `${index}.pdf`))
  return assembly
}

const WAYS = ['by name', 'by name, as an action', 'by an old name', 'by number'] as const

it.each(WAYS)('a link that leads to a page %s still does, behind another file and in another order', async (way) => {
  const file = await contents(way)
  expect((await linksOn(file, 0)).toSorted((one, other) => Number(one) - Number(other)), 'as it came').toEqual([1, 2])
  // Two files use the same names for places of their own.
  const assembly = await board(await makePdf([[300, 400]]), file, file)
  const pages = movePage(assembly.pages, 3, 1)
  const exported = await exportPdf({ ...assembly, pages })
  expect((await linksOn(exported, 2)).toSorted((one, other) => Number(one) - Number(other))).toEqual([1, 3])
  expect((await linksOn(exported, 4)).toSorted((one, other) => Number(one) - Number(other))).toEqual([5, 6])
})

it.each(WAYS)('a link that leads to a removed page %s leads nowhere, and does not name it', async (way) => {
  const assembly = await board(await contents(way))
  const exported = await exportPdf({ ...assembly, pages: deletePage(assembly.pages, 2) })
  expect(new Set(await linksOn(exported, 0))).toEqual(new Set([1, null]))
  for (const name of ['chapter.salaries2', PDFHexString.fromText('chapter.salaries2').asString()]) {
    expect(await holdsText(exported, name)).toBe(false)
  }
})
