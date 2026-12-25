/** Every document in tests/corpus/ goes through the app and comes out whole.
 *
 *  What counts as converted is read out of each document and never written down
 *  here (scripts/ooxml.mjs): the exported PDF must carry the text the document
 *  was authored with, and as many pages as its own structure implies. A file
 *  added to the corpus is covered without an edit to this one. */
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'
import {
  addFiles,
  corpusFile,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  startApp,
  type ServedApp,
} from './app-harness'
import { pdfTextByPage } from './helpers'
import { expectationsFor, missingStrings, writePackage } from '../scripts/ooxml.mjs'

const corpus = readdirSync(fileURLToPath(new URL('corpus', import.meta.url)))
  .filter((name) => /\.(docx|xlsx|pptx)$/.test(name) && !name.startsWith('~$'))
  .sort()

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 300_000)

afterAll(async () => {
  await app?.stop()
})

it('the corpus holds all three formats', () => {
  const formats = new Set(corpus.map((name) => name.slice(name.lastIndexOf('.') + 1)))
  expect([...formats].sort()).toEqual(['docx', 'pptx', 'xlsx'])
})

it('carries the text and the pages of every corpus document into the export', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin)
  let carried = 0
  for (const name of corpus) {
    const file = await corpusFile(name)
    const expected = expectationsFor(file.buffer)

    await addFiles(page, [file])
    expect(await refusals(page), name).toEqual([])
    const pages = (await pdfTextByPage(await exportedPdf(page))).slice(carried)
    carried += pages.length

    expect(pages.length, `${name}: pages`).toBeGreaterThanOrEqual(expected.minPages)
    expect(pages.length, `${name}: pages`).toBeLessThanOrEqual(expected.maxPages)
    expect(expected.strings.length, `${name}: authored text to look for`).toBeGreaterThan(0)
    expect(missingStrings(expected.strings, pages.join('\n')), `${name}: text missing from the PDF`).toEqual([])
  }
  await context.close()
}, 300_000)

const OPEN_DOCUMENT = 'urn:oasis:names:tc:opendocument:xmlns'
const OPEN_DOCUMENT_BODIES = {
  odt: { type: 'text', body: (text: string) => `<office:text><text:p>${text}</text:p></office:text>` },
  ods: {
    type: 'spreadsheet',
    body: (text: string) => '<office:spreadsheet><table:table table:name="One"><table:table-row>'
      + `<table:table-cell office:value-type="string"><text:p>${text}</text:p></table:table-cell>`
      + '</table:table-row></table:table></office:spreadsheet>',
  },
  odp: {
    type: 'presentation',
    body: (text: string) => '<office:presentation><draw:page draw:name="One">'
      + '<draw:frame svg:x="2cm" svg:y="2cm" svg:width="20cm" svg:height="4cm"><draw:text-box>'
      + `<text:p>${text}</text:p></draw:text-box></draw:frame></draw:page></office:presentation>`,
  },
}

/** The smallest OpenDocument file that says something. */
function openDocument(extension: keyof typeof OPEN_DOCUMENT_BODIES, text: string): Buffer {
  const { type, body } = OPEN_DOCUMENT_BODIES[extension]
  const mimetype = `application/vnd.oasis.opendocument.${type}`
  return writePackage([
    ['mimetype', mimetype],
    ['content.xml', `<?xml version="1.0" encoding="UTF-8"?><office:document-content office:version="1.2" ${
      ['office', 'text', 'table'].map((name) => `xmlns:${name}="${OPEN_DOCUMENT}:${name}:1.0"`).join(' ')
    } xmlns:draw="${OPEN_DOCUMENT}:drawing:1.0" xmlns:svg="${OPEN_DOCUMENT}:svg-compatible:1.0">`
      + `<office:body>${body(text)}</office:body></office:document-content>`],
    ['META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="${OPEN_DOCUMENT}:manifest:1.0" manifest:version="1.2">`
      + `<manifest:file-entry manifest:full-path="/" manifest:media-type="${mimetype}"/>`
      + '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>'],
  ])
}

it('opens OpenDocument and RTF files too', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin)
  const texts = { odt: 'Minutes of the meeting', ods: 'Hours per volunteer', odp: 'Plans for the spring', rtf: 'A letter to the board' }
  await addFiles(page, [
    ...(['odt', 'ods', 'odp'] as const).map((extension) =>
      droppedFile(`small.${extension}`, openDocument(extension, texts[extension]))),
    droppedFile('small.rtf', Buffer.from(`{\\rtf1\\ansi ${texts.rtf}\\par}`)),
  ])
  expect(await refusals(page)).toEqual([])
  const pages = (await pdfTextByPage(await exportedPdf(page))).map((text) => text.replace(/\s+/g, ' ').trim())
  expect(pages).toHaveLength(4)
  Object.values(texts).forEach((text, index) => expect(pages[index]).toContain(text))
  await context.close()
}, 300_000)
