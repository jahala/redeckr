// Render the conversion corpus for the fidelity judgement.
//
// Converts every document in tests/corpus/ through the real engine — the same
// office thread the app uses — and rasterises each page of each resulting PDF,
// so what gets judged against docs/fidelity-rubric.md is what a reader would
// actually see, not a text dump.
//
// Both halves run in the browser, because both belong there: LibreOffice-WASM
// converts, and pdf.js draws. Nothing here is a second implementation of the
// conversion: scripts/fidelity-convert.html loads the office thread the app uses.
//
// Run: node scripts/fidelity-render.mjs [outDir]
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { unpacked } from './fetch-engine.mjs'
import { listen } from './static-server.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const corpusDir = join(root, 'tests', 'corpus')
const outDir = process.argv[2] ?? join(root, 'docs', 'findings', 'fidelity')

// Wide enough to read a table cell, small enough to keep the folder reviewable.
const RENDER_WIDTH = 900

execFileSync(process.execPath, [join(root, 'scripts/fetch-engine.mjs')], { stdio: 'inherit' })

mkdirSync(outDir, { recursive: true })
const samples = readdirSync(corpusDir).filter((name) => /\.(docx|xlsx|pptx)$/.test(name)).sort()

// The page loads LibreOffice the way its publisher does, so it needs the two
// large files whole.
const large = new Map(await Promise.all(['soffice.wasm', 'soffice.data'].map(
  async (name) => /** @type {const} */ ([`/engine/lowa/${name}`, await unpacked(join(root, 'public/engine/lowa'), name)]),
)))
const { server, origin } = await listen([root, join(root, 'public'), large])
const browser = await chromium.launch()
const rendered = []
try {
  const converter = await browser.newPage()
  converter.on('pageerror', (error) => console.error('convert page error: ' + error.message))
  await converter.goto(`${origin}/scripts/fidelity-convert.html`)
  await converter.evaluate(() => window.engineReady)

  const raster = await browser.newPage()
  raster.on('pageerror', (error) => console.error('raster page error: ' + error.message))
  await raster.goto(`${origin}/scripts/fidelity-raster.html`)
  await raster.evaluate(() => window.rasterReady)

  for (const name of samples) {
    const source = readFileSync(join(corpusDir, name))
    const pdfBase64 = await converter.evaluate(
      ([file, data]) => window.convertToPdf(file, data),
      /** @type {const} */ ([name, source.toString('base64')]),
    )
    writeFileSync(join(outDir, `${name}.pdf`), Buffer.from(pdfBase64, 'base64'))

    const pages = await raster.evaluate(
      ([data, width]) => window.rasterise(data, width),
      /** @type {const} */ ([pdfBase64, RENDER_WIDTH]),
    )
    pages.forEach((png, index) => {
      const file = `${name}-p${index + 1}.png`
      writeFileSync(join(outDir, file), Buffer.from(png, 'base64'))
      rendered.push(file)
    })
    console.log(`${name} → ${name}.pdf, ${pages.length} page image(s)`)
  }
} finally {
  await browser.close()
  server.close()
}

console.log(`\n${samples.length} documents, ${rendered.length} page images in ${outDir}`)
console.log('judge them against docs/fidelity-rubric.md')
