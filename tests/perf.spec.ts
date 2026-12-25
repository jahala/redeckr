import { describe, expect, it } from 'vitest'
import { addSource, emptyAssembly, movePage } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { loadOrThrow, makePdf, pageSizesOf } from './helpers'

const EXPORT_BUDGET_MS = 3_000

function letterPages(count: number): Array<[number, number]> {
  return Array.from({ length: count }, () => [612, 792])
}

describe('export performance', () => {
  it('exporting a 200-page merge completes under 3 seconds', async () => {
    // Two real sources totalling 200 pages, every page carrying content.
    const first = await loadOrThrow(await makePdf(letterPages(120)), 'first.pdf')
    const second = await loadOrThrow(await makePdf(letterPages(80)), 'second.pdf')

    let assembly = addSource(addSource(emptyAssembly(), first), second)
    // A touched order, so the export walks a genuinely reordered array.
    assembly = { ...assembly, pages: movePage(assembly.pages, 199, 0) }

    const started = performance.now()
    const bytes = await exportPdf(assembly)
    const elapsed = performance.now() - started

    expect((await pageSizesOf(bytes)).length).toBe(200)
    expect(elapsed).toBeLessThan(EXPORT_BUDGET_MS)
  })
})
