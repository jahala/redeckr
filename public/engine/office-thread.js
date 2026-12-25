/* SPDX-License-Identifier: MIT */
// Runs inside the office thread (the LibreOffice-WASM web worker), loaded by
// zetaHelper once the engine has booted. It owns the only UNO code in the app:
// load a document from the worker's virtual filesystem, store it back out
// through LibreOffice's PDF export filter, and answer the main thread.
//
// Protocol (mirrored by src/engine/client.ts and scripts/fidelity-convert.html):
//   thread → main  { cmd: 'engine-ready' }                 once, after boot
//   main → thread  { cmd: 'convert', id, from, to }        paths in the worker FS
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

// LibreOffice has one PDF export filter per document module, and storeToURL
// rejects a filter that does not belong to the loaded model. Asking the model
// which services it supports picks the right one for any input LibreOffice can
// open — including formats this app has not heard of. Order matters: an Impress
// document is also a drawing document, and a Writer web document is also a text
// document, so the most specific service is tested first.
const PDF_FILTERS = [
  ['com.sun.star.sheet.SpreadsheetDocument', 'calc_pdf_Export'],
  ['com.sun.star.presentation.PresentationDocument', 'impress_pdf_Export'],
  ['com.sun.star.drawing.DrawingDocument', 'draw_pdf_Export'],
  ['com.sun.star.formula.FormulaProperties', 'math_pdf_Export'],
  ['com.sun.star.text.WebDocument', 'writer_web_pdf_Export'],
  ['com.sun.star.text.TextDocument', 'writer_pdf_Export'],
]

/** @param {any} model a UNO document */
function pdfFilterFor(model) {
  const info = model.queryInterface(zetajs.type.interface(css.lang.XServiceInfo))
  if (info === null) throw Error('loaded document does not report its type')
  for (const [service, filter] of PDF_FILTERS) {
    if (info.supportsService(service)) return filter
  }
  throw Error('no PDF export filter for this document type')
}

/** @param {any} model a UNO document */
function closeQuietly(model) {
  const closeable = model.queryInterface(zetajs.type.interface(css.util.XCloseable))
  if (closeable !== null) closeable.close(false)
  else model.dispose()
}

/** @param {string} from @param {string} to paths in the worker's own filesystem */
function convert(from, to) {
  const model = zHT.desktop.loadComponentFromURL('file://' + from, '_blank', 0, [HIDDEN])
  if (model === null) throw Error('LibreOffice could not open the document')
  try {
    model.storeToURL('file://' + to, [OVERWRITE, new css.beans.PropertyValue({
      Name: 'FilterName',
      Value: pdfFilterFor(model),
    })])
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
  const { cmd, id, from, to } = event.data
  if (cmd !== 'convert') throw Error('office thread: unknown command ' + cmd)
  try {
    convert(from, to)
    zHT.thrPort.postMessage({ cmd: 'converted', id })
  } catch (error) {
    zHT.thrPort.postMessage({ cmd: 'convert-failed', id, message: describe(error) })
  }
}

zHT.thrPort.postMessage({ cmd: 'engine-ready' })
