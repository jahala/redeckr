// Take the picture in the README, and the three in tests/ui-audit/ that the
// look of the app is judged on, from the running app.
//
// The app is started as `npm run dev` starts it, the documents of tests/corpus/
// are added to it, and the page is photographed when every thumbnail is drawn.
// It needs the conversion engine.
//
// Run: node scripts/screenshot.mjs
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const picture = `${root}docs/images/screenshot.png`
const pack = ['letter.docx', 'budget.xlsx', 'deck.pptx', 'memo.docx', 'roster.xlsx', 'pitch.pptx']

const server = await createServer({ root, server: { port: 0 }, logLevel: 'warn' })
await server.listen()
const browser = await chromium.launch()

/** @param {import('playwright').BrowserContextOptions} options */
async function open(options) {
  const page = await browser.newPage(options)
  await page.goto(server.resolvedUrls?.local[0] ?? '')
  await page.waitForFunction(() => document.body.dataset.phase === 'empty')
  return page
}

/** @param {import('playwright').Page} page @param {string[]} files */
async function add(page, files) {
  await page.setInputFiles('#file-input', files.map((name) => `${root}tests/${name}`))
  await page.waitForFunction(() => document.body.dataset.phase !== 'loading', null, { timeout: 240_000 })
  if (await page.isVisible('#ask-yes')) await page.click('#ask-yes')
  await page.waitForFunction(
    () => document.body.dataset.phase === 'ready' && document.querySelector('.thumb-box.pending') === null,
    null,
    { timeout: 240_000 },
  )
}

try {
  const board = await open({ viewport: { width: 1120, height: 672 }, deviceScaleFactor: 2 })
  await add(board, pack.map((name) => `corpus/${name}`))
  await board.screenshot({ path: picture })

  const audit = await open({ viewport: { width: 1652, height: 885 } })
  await audit.screenshot({ path: `${root}tests/ui-audit/01-empty.png` })
  await add(audit, ['fixtures/logo.png', 'fixtures/photo.jpg'])
  await audit.screenshot({ path: `${root}tests/ui-audit/02-ready.png` })
  await add(audit, ['fixtures/encrypted.pdf'])
  await audit.screenshot({ path: `${root}tests/ui-audit/03-error.png` })
  console.log(`wrote ${picture} and three in tests/ui-audit/`)
} finally {
  await browser.close()
  await server.close()
}
