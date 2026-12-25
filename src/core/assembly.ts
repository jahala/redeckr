import type { Assembly, PageRef, Rotation, Source } from './types'

export function emptyAssembly(): Assembly {
  return { sources: new Map(), pages: [] }
}

/** Register a source and append its pages to the visible sequence. */
export function addSource(assembly: Assembly, source: Source): Assembly {
  const sources = new Map(assembly.sources)
  sources.set(source.id, source)
  const appended: PageRef[] = Array.from({ length: source.pageCount }, (_, pageIndex) => ({
    sourceId: source.id,
    pageIndex,
    rotation: 0,
  }))
  return { sources, pages: [...assembly.pages, ...appended] }
}

function assertIndex(pages: readonly PageRef[], index: number, role: string): void {
  if (!Number.isInteger(index) || index < 0 || index >= pages.length) {
    throw new RangeError(`${role} ${index} is outside the page sequence (0..${pages.length - 1})`)
  }
}

/** The drag primitive: lift the page at `from` and drop it at `to`. */
export function movePage(pages: readonly PageRef[], from: number, to: number): readonly PageRef[] {
  assertIndex(pages, from, 'from-index')
  assertIndex(pages, to, 'to-index')
  const next = [...pages]
  const [lifted] = next.splice(from, 1)
  next.splice(to, 0, lifted as PageRef)
  return next
}

/** Rearrange to an explicit permutation: entry i of `order` names which
 *  current page comes i-th. Rejects anything that drops or repeats a page. */
export function applyOrder(pages: readonly PageRef[], order: readonly number[]): readonly PageRef[] {
  if (order.length !== pages.length) {
    throw new RangeError(`order has ${order.length} entries for ${pages.length} pages`)
  }
  const seen = new Set<number>()
  for (const index of order) {
    assertIndex(pages, index, 'order entry')
    if (seen.has(index)) throw new RangeError(`order repeats page ${index}`)
    seen.add(index)
  }
  return order.map((index) => pages[index] as PageRef)
}

/** Add quarter-turns to one page's export rotation. */
export function rotatePage(
  pages: readonly PageRef[],
  index: number,
  quarterTurns: number,
): readonly PageRef[] {
  assertIndex(pages, index, 'page index')
  return pages.map((page, i) => {
    if (i !== index) return page
    const rotation = ((((page.rotation + quarterTurns * 90) % 360) + 360) % 360) as Rotation
    return { ...page, rotation }
  })
}

/** Put a page into the sequence at `index`, or at the end when the sequence has
 *  become shorter than that. */
export function insertPage(pages: readonly PageRef[], index: number, page: PageRef): readonly PageRef[] {
  return [...pages.slice(0, index), page, ...pages.slice(index)]
}

/** Remove one page from the sequence. The source stays loaded — other
 *  references to it are untouched. */
export function deletePage(pages: readonly PageRef[], index: number): readonly PageRef[] {
  assertIndex(pages, index, 'page index')
  return pages.filter((_, i) => i !== index)
}
