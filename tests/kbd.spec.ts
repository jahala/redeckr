import { describe, expect, it } from 'vitest'
import { addSource, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { kbdStep, type KbdState } from '../src/ui/kbd'
import { loadOrThrow, makePdf, pageSizesOf } from './helpers'

// Unique page sizes identify each page after export.
const SIZES = [
  [100, 140],
  [110, 150],
  [120, 160],
  [130, 170],
] as const

async function fourPageAssembly() {
  const source = await loadOrThrow(await makePdf(SIZES), 'four.pdf')
  return addSource(emptyAssembly(), source)
}

function press(state: KbdState, keys: readonly string[]): KbdState {
  return keys.reduce((current, key) => kbdStep(current, key).state, state)
}

describe('keyboard-only reorder', () => {
  it('grab, arrow right twice, drop — the page exports two places later', async () => {
    const assembly = await fourPageAssembly()
    const start: KbdState = { pages: assembly.pages, focus: 0, grip: null }

    const grabbed = kbdStep(start, ' ')
    expect(grabbed.action).toBe('grab')
    expect(grabbed.state.grip).toEqual({ from: 0, at: 0 })

    const moved = kbdStep(kbdStep(grabbed.state, 'ArrowRight').state, 'ArrowRight')
    expect(moved.action).toBe('move')
    expect(moved.state.grip).toEqual({ from: 0, at: 2 })

    const dropped = kbdStep(moved.state, ' ')
    expect(dropped.action).toBe('drop')
    expect(dropped.state.grip).toBeNull()
    expect(dropped.state.focus).toBe(2)

    const sizes = await pageSizesOf(await exportPdf({ ...assembly, pages: dropped.state.pages }))
    expect(sizes).toEqual([SIZES[1], SIZES[2], SIZES[0], SIZES[3]])
  })

  it('arrows before a grab only move focus — the pages stay put', async () => {
    const assembly = await fourPageAssembly()
    const start: KbdState = { pages: assembly.pages, focus: 0, grip: null }

    const walked = press(start, ['ArrowRight', 'ArrowRight', 'ArrowLeft'])
    expect(walked.focus).toBe(1)
    expect(walked.grip).toBeNull()
    expect(walked.pages).toBe(assembly.pages)
  })

  it('Enter grabs and arrows carry the page up as well as down', async () => {
    const assembly = await fourPageAssembly()
    const start: KbdState = { pages: assembly.pages, focus: 0, grip: null }

    // Walk to the last page, grab it, carry it to the front with ArrowUp.
    const end = press(start, ['End', 'Enter', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'Enter'])
    expect(end.grip).toBeNull()
    expect(end.focus).toBe(0)

    const sizes = await pageSizesOf(await exportPdf({ ...assembly, pages: end.pages }))
    expect(sizes).toEqual([SIZES[3], SIZES[0], SIZES[1], SIZES[2]])
  })

  it('Escape cancels — order is restored and focus returns to the lifted spot', async () => {
    const assembly = await fourPageAssembly()
    const start: KbdState = { pages: assembly.pages, focus: 2, grip: null }

    const carried = press(start, [' ', 'ArrowLeft', 'ArrowLeft'])
    expect(carried.grip).toEqual({ from: 2, at: 0 })

    const cancelled = kbdStep(carried, 'Escape')
    expect(cancelled.action).toBe('cancel')
    expect(cancelled.state.grip).toBeNull()
    expect(cancelled.state.focus).toBe(2)
    expect(cancelled.state.pages).toEqual(assembly.pages)

    const sizes = await pageSizesOf(await exportPdf({ ...assembly, pages: cancelled.state.pages }))
    expect(sizes).toEqual([...SIZES])
  })

  it('movement clamps at the edges — the key is consumed, nothing shifts', async () => {
    const assembly = await fourPageAssembly()
    const grabbed = press({ pages: assembly.pages, focus: 0, grip: null }, [' '])

    const pastStart = kbdStep(grabbed, 'ArrowLeft')
    expect(pastStart.handled).toBe(true)
    expect(pastStart.state.pages).toBe(grabbed.pages)
    expect(pastStart.state.grip).toEqual({ from: 0, at: 0 })

    const atEnd = press(grabbed, ['End'])
    expect(atEnd.grip).toEqual({ from: 0, at: 3 })
    const pastEnd = kbdStep(atEnd, 'ArrowRight')
    expect(pastEnd.handled).toBe(true)
    expect(pastEnd.state.grip).toEqual({ from: 0, at: 3 })
  })

  it('Home and End carry a grabbed page to the far ends', async () => {
    const assembly = await fourPageAssembly()
    const start: KbdState = { pages: assembly.pages, focus: 1, grip: null }

    const toEnd = press(start, [' ', 'End', ' '])
    const sizes = await pageSizesOf(await exportPdf({ ...assembly, pages: toEnd.pages }))
    expect(sizes).toEqual([SIZES[0], SIZES[2], SIZES[3], SIZES[1]])
  })

  it('reorders across sources — a page from the second file lands between pages of the first', async () => {
    const first = await loadOrThrow(await makePdf([SIZES[0], SIZES[1]]), 'first.pdf')
    const second = await loadOrThrow(await makePdf([SIZES[2]]), 'second.pdf')
    const assembly = addSource(addSource(emptyAssembly(), first), second)

    // Grab the lone page of second.pdf (index 2) and carry it between first.pdf's pages.
    const done = press(
      { pages: assembly.pages, focus: 2, grip: null },
      [' ', 'ArrowLeft', ' '],
    )
    const sizes = await pageSizesOf(await exportPdf({ ...assembly, pages: done.pages }))
    expect(sizes).toEqual([SIZES[0], SIZES[2], SIZES[1]])
  })

  it('an empty board ignores every key', () => {
    const start: KbdState = { pages: [], focus: 0, grip: null }
    for (const key of [' ', 'Enter', 'ArrowRight', 'ArrowLeft', 'Home', 'End', 'Escape']) {
      const step = kbdStep(start, key)
      expect(step.handled).toBe(false)
      expect(step.state).toBe(start)
    }
  })

  it('keys that mean nothing pass through unhandled', async () => {
    const assembly = await fourPageAssembly()
    const idle: KbdState = { pages: assembly.pages, focus: 0, grip: null }
    expect(kbdStep(idle, 'a').handled).toBe(false)
    expect(kbdStep(idle, 'Escape').handled).toBe(false)

    const grabbed = press(idle, [' '])
    expect(kbdStep(grabbed, 'a').handled).toBe(false)
  })
})
