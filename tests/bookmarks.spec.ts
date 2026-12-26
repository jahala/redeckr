/** The chapters a PDF lists beside its pages, after files are put together.
 *
 *  They are read back with pdf.js, which has nothing to do with how they are
 *  written. */
import { PDFDocument, PDFHexString, PDFName, type PDFObject, type PDFRef } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it } from 'vitest'
import { addSource, deletePage, emptyAssembly, movePage } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import type { Assembly } from '../src/core/types'
import { holdsText, loadOrThrow, makePdf } from './helpers'

/** A bookmark: its title, the page it leads to, from 0, and those under it. */
type Chapter = readonly [title: string, page: number | null, ...under: Chapter[]]

/** The ways in which a file can say where a bookmark leads. */
type Way = 'page' | 'action' | 'name' | 'old name'

async function withChapters(pageCount: number, chapters: readonly Chapter[], way: Way = 'page'): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf(Array.from({ length: pageCount }, () => [300, 400] as const)))
  const { context, catalog } = doc
  const names: PDFObject[] = []
  const oldNames = context.obj({})
  const lead = (page: number): Record<string, PDFObject> => {
    const place = context.obj([doc.getPage(page).ref, 'XYZ', 20, 380, null])
    if (way === 'page') return { Dest: place }
    if (way === 'action') return { A: context.obj({ S: 'GoTo', D: place }) }
    if (way === 'name') {
      names.push(PDFHexString.fromText(`chapter ${page}`), context.obj({ D: place }))
      return { Dest: PDFHexString.fromText(`chapter ${page}`) }
    }
    oldNames.set(PDFName.of(`chapter${page}`), place)
    return { Dest: PDFName.of(`chapter${page}`) }
  }
  const write = (all: readonly Chapter[], parent: PDFRef): Record<string, PDFObject> => {
    const refs = all.map(() => context.nextRef())
    all.forEach(([title, page, ...under], index) => {
      const ref = refs[index] as PDFRef
      const [before, after] = [refs[index - 1], refs[index + 1]]
      context.assign(ref, context.obj({
        Title: PDFHexString.fromText(title),
        Parent: parent,
        ...(page === null ? {} : lead(page)),
        ...(before === undefined ? {} : { Prev: before }),
        ...(after === undefined ? {} : { Next: after }),
        ...(under.length === 0 ? {} : write(under, ref)),
      }))
    })
    return { First: refs[0] as PDFRef, Last: refs.at(-1) as PDFRef, Count: context.obj(all.length) }
  }
  const top = context.nextRef()
  context.assign(top, context.obj(write(chapters, top)))
  catalog.set(PDFName.of('Outlines'), top)
  if (names.length > 0) catalog.set(PDFName.of('Names'), context.obj({ Dests: { Kids: [context.obj({ Names: names })] } }))
  catalog.set(PDFName.of('Dests'), oldNames)
  return doc.save()
}

/** The bookmarks of a PDF, as a reader finds them. */
async function chaptersOf(bytes: Uint8Array): Promise<Chapter[]> {
  const doc = await getDocument({ data: bytes.slice() }).promise
  type Item = Awaited<ReturnType<typeof doc.getOutline>>[number]
  const read = (items: readonly Item[]): Promise<Chapter[]> => Promise.all(items.map(async ({ title, dest, items: under }) => {
    const place = Array.isArray(dest) ? (dest as [Parameters<typeof doc.getPageIndex>[0]])[0] : null
    return [title, place === null ? null : await doc.getPageIndex(place), ...await read(under as Item[])] as const
  }))
  return read((await doc.getOutline() as Item[] | null) ?? [])
}

async function board(...files: readonly Uint8Array[]): Promise<Assembly> {
  let assembly = emptyAssembly()
  for (const [index, bytes] of files.entries()) assembly = addSource(assembly, await loadOrThrow(bytes, `secret-name-${index}.pdf`))
  return assembly
}

it.each(['page', 'action', 'name', 'old name'] as const)('keeps the bookmarks of every file, given by %s', async (way) => {
  const report = await withChapters(3, [['Årsrapport 年', 0, ['Income', 1], ['Costs', 2]]], way)
  const plan = await withChapters(2, [['Plan', 1]], way)
  const pdf = await exportPdf(await board(report, await makePdf([[300, 400]]), plan))
  expect(await chaptersOf(pdf)).toEqual([['Årsrapport 年', 0, ['Income', 1], ['Costs', 2]], ['Plan', 5]])
  expect(await holdsText(pdf, 'secret-name'), 'the name of a file is nobody’s business').toBe(false)
})

it('puts them in the order that the pages have now', async () => {
  const one = await withChapters(2, [['One', 0], ['Two', 1]])
  const three = await withChapters(1, [['Three', 0]])
  const assembly = await board(one, three)
  const pages = movePage(movePage(assembly.pages, 2, 0), 2, 1)
  expect(await chaptersOf(await exportPdf({ ...assembly, pages }))).toEqual([['Three', 0], ['Two', 1], ['One', 2]])
})

it('leaves out a bookmark to a page that was taken out, and keeps those under it', async () => {
  const file = await withChapters(4, [['Kept', 0], ['Severance', 1, ['Still here', 2], ['Salaries', 1]], ['Loose heading', null, ['Last', 3]], ['Empty heading', null]])
  const assembly = await board(file)
  const pdf = await exportPdf({ ...assembly, pages: deletePage(assembly.pages, 1) })
  expect(await chaptersOf(pdf)).toEqual([['Kept', 0], ['Still here', 1], ['Loose heading', null, ['Last', 2]]])
  for (const title of ['Severance', 'Salaries']) {
    expect(await holdsText(pdf, PDFHexString.fromText(title).asString()), title).toBe(false)
  }
})

it('leaves the list of a file as its author made it, when its pages were not moved', async () => {
  const index = await withChapters(3, [['Zebra', 2], ['Ant', 0], ['Bear', 1]])
  const pdf = await exportPdf(await board(await withChapters(1, [['Before', 0]]), index, await withChapters(1, [['After', 0]])))
  expect(await chaptersOf(pdf)).toEqual([['Before', 0], ['Zebra', 3], ['Ant', 1], ['Bear', 2], ['After', 4]])
})

it('leads to the first of a page that is there twice', async () => {
  const assembly = await board(await withChapters(2, [['One', 0], ['Two', 1]]))
  const [one, two] = assembly.pages as [Assembly['pages'][number], Assembly['pages'][number]]
  expect(await chaptersOf(await exportPdf({ ...assembly, pages: [two, one, two] }))).toEqual([['Two', 0], ['One', 1]])
})

it('has no list of bookmarks when nothing is left to put in it', async () => {
  const assembly = await board(await withChapters(2, [['Gone', 1]]), await makePdf([[300, 400]]))
  const pdf = await exportPdf({ ...assembly, pages: deletePage(assembly.pages, 1) })
  expect((await PDFDocument.load(pdf)).catalog.has(PDFName.of('Outlines'))).toBe(false)
})

it('opens the places a bookmark leads to, and the chapters, as they were', async () => {
  const pdf = await PDFDocument.load(await exportPdf(await board(await withChapters(2, [['One', 0, ['Under', 1]]]))))
  const written = pdf.context.enumerateIndirectObjects().map(([, object]) => object.toString()).filter((text) => text.includes('/Title'))
  expect(written).toHaveLength(2)
  for (const text of written) expect(text).toMatch(/\/Dest \[ \d+ 0 R \/XYZ 20 380 null \]/)
  expect(written[0]).toContain('/Count 1')
})

it('is not caught in a list that goes round in a circle', async () => {
  const doc = await PDFDocument.load(await withChapters(1, [['Round', 0], ['And round', 0]]))
  const items = doc.context.enumerateIndirectObjects().filter(([, object]) => object.toString().includes('/Title'))
  const [[first, one], [, two]] = items as [[PDFRef, PDFObject], [PDFRef, PDFObject]]
  ;(two as unknown as { set(key: PDFName, value: PDFObject): void }).set(PDFName.of('Next'), first)
  ;(one as unknown as { set(key: PDFName, value: PDFObject): void }).set(PDFName.of('First'), first)
  expect(await chaptersOf(await exportPdf(await board(await doc.save())))).toEqual([['Round', 0], ['And round', 0]])
})
