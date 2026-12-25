import { describe, expect, it } from 'vitest'
import { addSource, applyOrder, emptyAssembly, movePage } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { loadOrThrow, makePdf, pageSizesOf } from './helpers'

// Unique page sizes identify each page after export.
const SIZES = [
  [100, 140],
  [110, 150],
  [120, 160],
] as const

describe('reordering pages', () => {
  it('reorder [1,2,3] → [3,1,2] exports pages in exactly that sequence', async () => {
    const source = await loadOrThrow(await makePdf(SIZES), 'three.pdf')
    const assembly = addSource(emptyAssembly(), source)

    // The drag primitive: pick up page 3, drop it in front of page 1.
    const reordered = { ...assembly, pages: movePage(assembly.pages, 2, 0) }
    const sizes = await pageSizesOf(await exportPdf(reordered))

    expect(sizes).toEqual([SIZES[2], SIZES[0], SIZES[1]])
  })

  it('an explicit permutation exports the same sequence as the equivalent drag', async () => {
    const source = await loadOrThrow(await makePdf(SIZES), 'three.pdf')
    const assembly = addSource(emptyAssembly(), source)

    const viaOrder = { ...assembly, pages: applyOrder(assembly.pages, [2, 0, 1]) }
    const sizes = await pageSizesOf(await exportPdf(viaOrder))

    expect(sizes).toEqual([SIZES[2], SIZES[0], SIZES[1]])
  })

  it('rejects an order that is not a permutation of the current pages', async () => {
    const source = await loadOrThrow(await makePdf(SIZES), 'three.pdf')
    const assembly = addSource(emptyAssembly(), source)

    expect(() => applyOrder(assembly.pages, [0, 0, 1])).toThrow(RangeError)
    expect(() => applyOrder(assembly.pages, [0, 1])).toThrow(RangeError)
  })
})
