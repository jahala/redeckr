/** Nothing leaves the tab while the engine converts, checked on the wire.
 *
 *  The engine is LibreOffice: a large program from elsewhere, with threads of
 *  its own. It gets the document, so it is watched like the app is
 *  (tests/privacy.spec.ts, tests/wiretap.ts). */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, corpusFile, droppedFile, refusals, startApp, tileCount, visitApp, type ServedApp } from './app-harness'
import { lettersOut, wiretap } from './wiretap'
import { docx } from './word-files'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: true })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

it('never sends a byte of an office file anywhere', async () => {
  const documents = [
    ...await Promise.all(['memo.docx', 'budget.xlsx', 'deck.pptx'].map(corpusFile)),
    // A font is asked for because of what is in this one.
    droppedFile('thai.docx', docx(['ภาษาไทย'])),
  ]
  const tap = await wiretap(app)
  const page = await tap.context.newPage()
  await visitApp(page, app.origin)
  await addFiles(page, documents)
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page), 'two pages, one sheet, three slides, one page').toBe(7)

  expect(tap.received()).toBeGreaterThan(0)
  expect(lettersOut(tap, documents, 'Internal memo')).toEqual({ elsewhere: [], uploads: [], carrying: [] })
  await tap.close()
}, 300_000)
