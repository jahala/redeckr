/** import-pptx — a deck becomes pages, one per slide, at the slide's own size.
 *
 *  A presentation states its own geometry: `<p:sldIdLst>` is the slides it
 *  holds and `<p:sldSz>` the size each one is authored at. Both assertions
 *  below are read out of the dropped file (scripts/ooxml.mjs) and never
 *  written down beside it, so they hold for any deck rather than for the three
 *  in tests/corpus/.
 *
 *  The measurement is taken on the app's own output. A deck is handed to the
 *  running app through its file input, and the PDF it exports is read back out
 *  of the browser's download — the same bytes a reader would get. That covers
 *  the whole path in one statement: LibreOffice-WASM converting inside the
 *  tab, the load path counting the pages, and the export copying them.
 *
 *  The corpus is entirely widescreen, which on its own cannot tell "the deck's
 *  size was preserved" from "every deck comes out 960 × 540". So one corpus
 *  deck is re-authored at 4:3 and dropped alongside the others: a single pack
 *  ends up holding both shapes, and every page has to be the shape its own
 *  deck declared. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, PDFName } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'playwright'
import {
  addFiles,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  type DroppedFile,
  startApp,
  type ServedApp,
} from './app-harness'
import { pageSizesOf } from './helpers'
import { readPackage, slideGeometryOf, writePackage, type SlideGeometry } from '../scripts/ooxml.mjs'

const corpusDir = fileURLToPath(new URL('corpus', import.meta.url))

/** LibreOffice keeps page geometry on a 1/100 mm grid, so a size that is exact
 *  in EMU can land a fraction of a point away. Anything larger than these is a
 *  different page, not a rounding. */
const SIZE_TOLERANCE_PT = 0.5
const RATIO_TOLERANCE = 0.001

type ConvertedDeck = {
  readonly name: string
  /** What the deck itself declares. */
  readonly declared: SlideGeometry
  /** The pages this deck contributed to the exported PDF, in order. */
  readonly pages: ReadonlyArray<readonly [number, number]>
  /** Tiles the page grid gained when the deck was added. */
  readonly tiles: number
}

/** A deck re-authored at another slide size. Everything else about the package
 *  is left alone: same slides, same shapes, one number changed, so the only
 *  thing the conversion can answer differently is its geometry. */
function reauthored(source: Buffer, name: string, cx: number, cy: number): DroppedFile {
  const parts = readPackage(source)
  const presentation = parts.get('ppt/presentation.xml')
  if (presentation === undefined) throw new Error(`${name}: source is not a pptx package`)
  const xml = presentation.toString('utf8')
  const resized = xml.replace(/<p:sldSz\s[^>]*>/, `<p:sldSz cx="${cx}" cy="${cy}"/>`)
  if (resized === xml) throw new Error(`${name}: source declares no slide size to change`)
  parts.set('ppt/presentation.xml', Buffer.from(resized, 'utf8'))
  return droppedFile(name, writePackage(parts))
}

function decksToDrop(): DroppedFile[] {
  const corpus = readdirSync(corpusDir).filter((name) => name.endsWith('.pptx')).sort()
  if (corpus.length === 0) throw new Error(`no .pptx files in ${corpusDir}`)
  const decks = corpus.map((name) => droppedFile(name, readFileSync(join(corpusDir, name))))
  // The longest deck carries the variant, so the second shape is measured on
  // every one of its pages rather than on a single slide.
  const longest = decks.reduce((most, deck) =>
    slideGeometryOf(deck.buffer).slides > slideGeometryOf(most.buffer).slides ? deck : most)
  // 10 × 7.5 inches: the shape every deck had before widescreen.
  return [...decks, reauthored(longest.buffer, `4x3-${longest.name}`, 9_144_000, 6_858_000)]
}

let app: ServedApp
let page: Page
const converted: ConvertedDeck[] = []
/** The PDF with all the decks in it. */
let pack: Uint8Array

beforeAll(async () => {
  app = await startApp({ engine: true })
  page = await openApp(await app.browser.newContext(), app.origin)

  // Each deck is dropped on its own and the pack exported straight after, so
  // the pages that appeared are attributable to it. What was in the pack
  // before is measured, never assumed: a deck that converts to the wrong
  // number of pages then shows up as a wrong count here and not as a silent
  // shift of every later deck's pages.
  const decks = decksToDrop()
  let carried = 0
  let tilesBefore = 0
  for (const deck of decks) {
    await addFiles(page, [deck])
    expect(await refusals(page), `the app refused ${deck.name}`).toEqual([])

    pack = await exportedPdf(page)
    const sizes = await pageSizesOf(pack)
    const tiles = await page.locator('#page-grid .tile').count()
    converted.push({
      name: deck.name,
      declared: slideGeometryOf(deck.buffer),
      pages: sizes.slice(carried),
      tiles: tiles - tilesBefore,
    })
    carried = sizes.length
    tilesBefore = tiles
  }
  // Assertions that iterate an empty list pass without measuring anything.
  expect(converted.map((deck) => deck.name)).toEqual(decks.map((deck) => deck.name))
}, 900_000)

afterAll(async () => {
  await app?.stop()
})

describe('a dropped deck', () => {
  it('becomes one page per slide', () => {
    for (const deck of converted) {
      expect(deck.pages.length, `${deck.name}: ${deck.declared.slides} slides in the deck`)
        .toBe(deck.declared.slides)
      expect(deck.tiles, `${deck.name}: the page grid should show one tile per slide`)
        .toBe(deck.declared.slides)
    }
  })

  it('brings no bookmarks that nobody made, as "Slide 1" is', async () => {
    expect((await PDFDocument.load(pack)).catalog.has(PDFName.of('Outlines'))).toBe(false)
  })

  it('keeps the dimensions its slides were authored at', () => {
    for (const { name, declared, pages } of converted) {
      const wanted = `${declared.width} × ${declared.height} pt`
      for (const [index, [width, height]] of pages.entries()) {
        const off = `${name} page ${index + 1} is ${width} × ${height} pt, should be ${wanted}`
        expect(Math.abs(width - declared.width), off).toBeLessThanOrEqual(SIZE_TOLERANCE_PT)
        expect(Math.abs(height - declared.height), off).toBeLessThanOrEqual(SIZE_TOLERANCE_PT)
      }
    }
  })

  it('keeps its aspect ratio — a 16:9 deck stays 16:9', () => {
    const ratios = converted.map(({ name, declared, pages }) => ({
      name,
      declared: declared.width / declared.height,
      exported: pages.map(([width, height]) => width / height),
    }))
    for (const { name, declared, exported } of ratios) {
      for (const [index, ratio] of exported.entries()) {
        expect(
          Math.abs(ratio - declared),
          `${name} page ${index + 1} is ${ratio.toFixed(4)} wide to high,`
          + ` the deck declares ${declared.toFixed(4)}`,
        ).toBeLessThanOrEqual(RATIO_TOLERANCE)
      }
    }
    // The corpus decks are widescreen and the re-authored one is not: the pack
    // holds both shapes at once, so no page size can be coming from a default.
    expect(new Set(ratios.map((deck) => deck.declared.toFixed(4))).size,
      'the decks under test should not all be the same shape').toBeGreaterThan(1)
    expect(
      ratios.some((deck) => Math.abs(deck.declared - 16 / 9) <= RATIO_TOLERANCE
        && deck.exported.every((ratio) => Math.abs(ratio - 16 / 9) <= RATIO_TOLERANCE)),
      'a 16:9 deck should have come out 16:9',
    ).toBe(true)
  })
})
