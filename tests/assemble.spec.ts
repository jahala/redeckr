import { describe, expect, it } from 'vitest'
import { addSource, applyOrder, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { loadOrThrow, makePdf, pageSizesOf } from './helpers'

// Every page gets a unique size so we can tell, after export, exactly which
// source page landed where — a lossless copy preserves page dimensions.
const THREE = [
  [100, 140],
  [110, 150],
  [120, 160],
] as const
const TWO = [
  [200, 240],
  [210, 250],
] as const

describe('merging two PDFs', () => {
  it('a 3-page and a 2-page PDF yield exactly 5 pages in the chosen order', async () => {
    const three = await loadOrThrow(await makePdf(THREE), 'three.pdf')
    const two = await loadOrThrow(await makePdf(TWO), 'two.pdf')

    let assembly = addSource(addSource(emptyAssembly(), three), two)
    expect(assembly.pages).toHaveLength(5)

    // Chosen order interleaves the sources: 3.1, 2.1, 3.2, 2.2, 3.3
    assembly = { ...assembly, pages: applyOrder(assembly.pages, [0, 3, 1, 4, 2]) }
    const sizes = await pageSizesOf(await exportPdf(assembly))

    expect(sizes).toEqual([THREE[0], TWO[0], THREE[1], TWO[1], THREE[2]])
  })

  it('appending keeps each source’s own page order when nothing is reordered', async () => {
    const three = await loadOrThrow(await makePdf(THREE), 'three.pdf')
    const two = await loadOrThrow(await makePdf(TWO), 'two.pdf')

    const assembly = addSource(addSource(emptyAssembly(), three), two)
    const sizes = await pageSizesOf(await exportPdf(assembly))

    expect(sizes).toEqual([...THREE, ...TWO])
  })

  it('tells how many pages it has taken over, file by file, and waits for the answer', async () => {
    const three = await loadOrThrow(await makePdf(THREE), 'three.pdf')
    const two = await loadOrThrow(await makePdf(TWO), 'two.pdf')
    let assembly = addSource(addSource(emptyAssembly(), three), two)
    assembly = { ...assembly, pages: applyOrder(assembly.pages, [0, 3, 1, 4, 2]) }

    const told: Array<number | string> = []
    await exportPdf(assembly, async (done) => {
      told.push(done)
      await new Promise((resolve) => { setImmediate(resolve) })
      told.push('drawn')
    })
    expect(told).toEqual([3, 'drawn', 5, 'drawn'])
  })
})
