/* SPDX-License-Identifier: MIT */
// Runs inside the office thread (the LibreOffice-WASM web worker), loaded by
// zetaHelper once the engine has booted. It owns the only UNO code in the app:
// load a document from the worker's virtual filesystem, store it back out as a
// PDF, as an OpenDocument file or as both, and answer the main thread.
//
// Protocol (mirrored by src/engine/client.ts and scripts/fidelity-convert.html):
//   thread → main  { cmd: 'engine-ready' }                 once, after boot
//   main → thread  { cmd: 'convert', id, from, pdf, open, fonts }
//                                                          paths in the worker FS; all but
//                                                          from are optional
//   thread → main  { cmd: 'converted', id }
//                  { cmd: 'convert-failed', id, message }

// Found beside this file, wherever the app is served from. The address is worked
// out here because a fresh clone has no such file for the type checker to read.
const { ZetaHelperThread } = /** @type {typeof import('../../src/engine/zeta-helper.d.ts')} */ (
  await import(new URL('zeta/zetaHelper.js', import.meta.url).href)
)

const zHT = new ZetaHelperThread()
const zetajs = zHT.zetajs
const css = zHT.css

const HIDDEN = new css.beans.PropertyValue({ Name: 'Hidden', Value: true })
const OVERWRITE = new css.beans.PropertyValue({ Name: 'Overwrite', Value: true })

// The headings of a text become bookmarks. Slides and sheets get none, for there
// LibreOffice makes up "Slide 1", "Slide 2" and so on, which nobody wrote.
/** @param {boolean} wanted */
const bookmarks = (wanted) => new css.beans.PropertyValue({
  Name: 'FilterData',
  Value: new zetajs.Any(zetajs.type.sequence(zetajs.type.struct(css.beans.PropertyValue)), [
    new css.beans.PropertyValue({ Name: 'ExportBookmarks', Value: wanted }),
  ]),
})

// LibreOffice has one PDF export filter per document module, and one for
// OpenDocument, and storeToURL rejects a filter that does not belong to the
// loaded model. Asking the model which services it supports picks the right one
// for any input LibreOffice can open — including formats this app has not heard
// of. Order matters: an Impress document is also a drawing document, and a
// Writer web document is also a text document, so the most specific service is
// tested first.
const FILTERS = [
  { service: 'com.sun.star.sheet.SpreadsheetDocument', pdf: 'calc_pdf_Export', open: 'calc8' },
  { service: 'com.sun.star.presentation.PresentationDocument', pdf: 'impress_pdf_Export', open: 'impress8' },
  { service: 'com.sun.star.drawing.DrawingDocument', pdf: 'draw_pdf_Export', open: 'draw8' },
  { service: 'com.sun.star.formula.FormulaProperties', pdf: 'math_pdf_Export', open: 'math8' },
  { service: 'com.sun.star.text.WebDocument', pdf: 'writer_web_pdf_Export', open: 'writerweb8_writer' },
  { service: 'com.sun.star.text.TextDocument', pdf: 'writer_pdf_Export', open: 'writer8' },
]

/** @param {any} model a UNO document */
function filtersFor(model) {
  const info = model.queryInterface(zetajs.type.interface(css.lang.XServiceInfo))
  if (info === null) throw Error('loaded document does not report its type')
  const filters = FILTERS.find(({ service }) => info.supportsService(service))
  if (filters === undefined) throw Error('no export filter for this document type')
  return filters
}

/** @param {any} model a UNO document */
function closeQuietly(model) {
  const closeable = model.queryInterface(zetajs.type.interface(css.util.XCloseable))
  if (closeable !== null) closeable.close(false)
  else model.dispose()
}

// Fonts. LibreOffice looks for another font by itself when a letter is not in the
// one that the document names, and it is not good at it: it breaks up the letters
// of Khmer and Burmese, and beside an emoji it loses text. So the text that needs
// one of the added fonts is told so, in the document that is open. That document
// is only in memory, and nobody's file changes.

/** Text to draw in a font of ours: `pattern` finds it and `sign` finds one
 *  character of it, as regular expressions that JavaScript and LibreOffice both
 *  read. LibreOffice keeps three fonts for every text, and `kind` is which of
 *  them is the one for this script.
 *  @typedef {{ family: string, pattern: string, sign: string, kind: 'Asian' | 'Complex' | 'any' }} Naming */

/** @param {any} range anything with letters in it @param {Naming} font */
function setFont(range, { family, kind }) {
  for (const each of kind === 'any' ? ['', 'Asian', 'Complex'] : [kind]) range.setPropertyValue(`CharFontName${each}`, family)
}

/** The text of one shape or one cell. Every object that LibreOffice hands over
 *  takes a millisecond or more, so one cursor does it all.
 *  @param {any} text @param {Naming[]} fonts */
function nameInText(text, fonts) {
  const said = text.getString()
  const places = fonts.flatMap((font) => Array.from(said.matchAll(new RegExp(font.pattern, 'gu')), (match) => ({ font, match })))
  if (places.length === 0) return
  const cursor = text.createTextCursor()
  for (const { font, match } of places) {
    cursor.gotoStart(false)
    go(cursor, match.index, false)
    go(cursor, match[0].length, true)
    setFont(cursor, font)
  }
}

/** A step is at most 32,767 letters. @param {any} cursor @param {number} letters @param {boolean} selecting */
function go(cursor, letters, selecting) {
  for (let left = letters; left > 0; left -= 32_767) cursor.goRight(Math.min(left, 32_767), selecting)
}

/** @param {any} object @param {any} type an interface @returns {boolean} */
const is = (object, type) => Boolean(object.queryInterface(zetajs.type.interface(type)))

/** Every shape on a page, those inside groups and tables too.
 *  @param {any} shapes @param {Naming[]} fonts */
function nameInShapes(shapes, fonts) {
  for (let index = 0; index < shapes.getCount(); index += 1) {
    const shape = shapes.getByIndex(index)
    const type = shape.getShapeType()
    if (type === 'com.sun.star.drawing.GroupShape') {
      nameInShapes(shape, fonts)
    } else if (type === 'com.sun.star.drawing.TableShape') {
      const table = shape.getPropertyValue('Model')
      for (let row = 0; row < table.getRows().getCount(); row += 1) {
        for (let column = 0; column < table.getColumns().getCount(); column += 1) {
          nameInText(table.getCellByPosition(column, row), fonts)
        }
      }
    } else if (is(shape, css.text.XText)) {
      nameInText(shape, fonts)
    }
  }
}

/** Where LibreOffice finds a pattern by itself. @param {any} searchable @param {string} pattern */
function find(searchable, pattern) {
  const search = searchable.createSearchDescriptor()
  search.setPropertyValue('SearchRegularExpression', true)
  search.setSearchString(pattern)
  return searchable.findAll(search)
}

/** @param {any} model a UNO document @param {Naming[]} fonts */
function nameFonts(model, fonts) {
  if (is(model, css.text.XTextDocument)) {
    // All at once, as a selection. One by one, a long document takes minutes.
    const view = model.getCurrentController()
    for (const font of fonts) {
      const found = find(model, font.pattern)
      // Selecting nothing keeps the selection of the font before.
      if (found.getCount() === 0) continue
      view.select(found)
      setFont(view.getViewCursor(), font)
    }
    nameInShapes(model.getDrawPage(), fonts)
    return
  }
  const pages = model.getDrawPages()
  for (let index = 0; index < pages.getCount(); index += 1) nameInShapes(pages.getByIndex(index), fonts)
  if (!is(model, css.sheet.XSpreadsheetDocument)) {
    const masters = model.getMasterPages()
    for (let index = 0; index < masters.getCount(); index += 1) nameInShapes(masters.getByIndex(index), fonts)
    return
  }
  const sheets = model.getSheets()
  for (let index = 0; index < sheets.getCount(); index += 1) nameInSheet(sheets.getByIndex(index), fonts)
}

/** A letter that few fonts have, so that LibreOffice has to look for another. */
const UNCOMMON = '(?![\u0000-\u052f\u1e00-\u1fff])\\p{L}'

/** Finds text in which two fonts would get in each other's way, or null when there
 *  can be none. It looks from the start of the text only, because a cell can be
 *  long. @param {Naming[]} fonts */
function crowded(fonts) {
  const ways = fonts.flatMap(({ sign, kind }, index) => {
    const others = kind === 'any'
      ? [UNCOMMON]
      : fonts.slice(index + 1).filter((other) => other.kind === kind).map((other) => other.sign)
    return others.map((other) => `^(?=[\\s\\S]*${sign})[\\s\\S]*${other}`)
  })
  return ways.length === 0 ? null : ways.join('|')
}

/** A cell has one font for each kind of script, and all cells can get it at once.
 *  Going into a cell takes long, so only a cell that needs two of one kind is
 *  given its fonts word by word. An emoji beside common letters needs nothing.
 *  @param {any} sheet @param {Naming[]} fonts */
function nameInSheet(sheet, fonts) {
  for (const font of fonts) {
    const cells = font.kind === 'any' ? null : find(sheet, font.pattern)
    if (cells) setFont(cells, font)
  }
  const pattern = crowded(fonts)
  const found = pattern === null ? null : find(sheet, pattern)
  if (!found) return
  const cells = found.getCells().createEnumeration()
  while (cells.hasMoreElements()) nameInText(cells.nextElement(), fonts)
}

/** Paths are in the worker's own filesystem.
 *  @param {string} from @param {{ pdf?: string, open?: string }} to @param {Naming[]} fonts */
function convert(from, to, fonts) {
  const model = zHT.desktop.loadComponentFromURL('file://' + from, '_blank', 0, [HIDDEN])
  if (model === null) throw Error('LibreOffice could not open the document')
  try {
    const filters = filtersFor(model)
    if (fonts.length > 0) {
      // There is nothing to undo, and no reason to lay out the page each time.
      model.getUndoManager().lock()
      model.lockControllers()
      nameFonts(model, fonts)
      model.unlockControllers()
    }
    for (const kind of /** @type {const} */ (['pdf', 'open'])) {
      if (to[kind] === undefined) continue
      model.storeToURL('file://' + to[kind], [
        OVERWRITE,
        new css.beans.PropertyValue({ Name: 'FilterName', Value: filters[kind] }),
        ...(kind === 'pdf' ? [bookmarks(is(model, css.text.XTextDocument))] : []),
      ])
    }
  } finally {
    closeQuietly(model)
  }
}

// A UNO throw arrives as an opaque handle; catchUnoException turns it back into
// something with a Message. Anything else is already a JS error.
/** @param {unknown} error */
function describe(error) {
  try {
    const exc = zetajs.catchUnoException(error)
    return `${zetajs.getAnyType(exc)}: ${exc.Message}`
  } catch {
    return error instanceof Error ? error.message : String(error)
  }
}

zHT.thrPort.onmessage = (event) => {
  const { cmd, id, from, pdf, open, fonts = [] } = event.data
  if (cmd !== 'convert') throw Error('office thread: unknown command ' + cmd)
  try {
    convert(from, { pdf, open }, fonts)
    zHT.thrPort.postMessage({ cmd: 'converted', id })
  } catch (error) {
    zHT.thrPort.postMessage({ cmd: 'convert-failed', id, message: describe(error) })
  }
}

zHT.thrPort.postMessage({ cmd: 'engine-ready' })
