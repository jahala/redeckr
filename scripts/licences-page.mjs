// Writes licences.html into the build: what the app is made of, and the licence
// of each part. The packages are read from what was bundled, so a new one cannot
// be forgotten. The words about the converter are in licences/page.html.
import { readFileSync, readdirSync } from 'node:fs'
import pin from './engine-pin.json' with { type: 'json' }

const root = new URL('../', import.meta.url)

/** Whose typeface it is. The file in src/ui/ holds only the letters the app needs. */
const FONT = 'Copyright 2023 The Schibsted-Grotesk Project Authors (https://github.com/schibsted/schibsted-grotesk)'

/** Whose the letters are for answers in a form (src/form-letters/). */
const FORM_FONT = 'Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic)'

/** @param {string} path */
const read = (path) => readFileSync(new URL(path, root), 'utf8')

/** @param {string} text */
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** @param {string} title @param {string} text */
const entry = (title, text) =>
  `<details><summary>${escape(title)}</summary><pre>${escape(text.trim())}</pre></details>`

/** @param {string} name */
function packageEntry(name) {
  const file = readdirSync(new URL(`node_modules/${name}/`, root)).find((path) => /^licen[cs]e(\.|$)/i.test(path))
  if (file === undefined) throw new Error(`${name} has no licence file to pass on`)
  const { version, license } = JSON.parse(read(`node_modules/${name}/package.json`))
  return entry(`${name} ${version}, ${license}`, read(`node_modules/${name}/${file}`))
}

/** The page.
 *  @param {Iterable<string>} moduleIds every file that went into the build */
function licencesPage(moduleIds) {
  // zetajs is not bundled. scripts/fetch-engine.mjs copies it beside the engine.
  const names = new Set(['zetajs'])
  for (const id of moduleIds) {
    const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id)?.[1]
    if (name !== undefined) names.add(name)
  }
  /** @type {Record<string, () => string>} */
  const parts = {
    app: () => entry('reDeckr, MIT', read('LICENSE')),
    packages: () => [...names].sort().map(packageEntry).join('\n'),
    pdfjs: () => [
      ['OpenJPEG', 'OPENJPEG'],
      ['the JBIG2 reader of PDFium', 'JBIG2'],
      ['how pdf.js builds OpenJPEG', 'PDFJS_OPENJPEG'],
      ['how pdf.js builds the JBIG2 reader', 'PDFJS_JBIG2'],
    ].map(([title, file]) => entry(`Inside pdfjs-dist: ${title}`, read(`node_modules/pdfjs-dist/wasm/LICENSE_${file}`))).join('\n'),
    qpdf: () => entry('Inside qpdf-wasm: qpdf, libjpeg-turbo, zlib, Emscripten', read('licences/inside-qpdf-wasm.txt')),
    font: () => entry('Schibsted Grotesk, SIL Open Font License 1.1', `${FONT}\n\n${read('licences/OFL-1.1.txt')}`),
    formFont: () => entry('Noto Sans, SIL Open Font License 1.1', `${FORM_FONT}\n\n${read('licences/OFL-1.1.txt')}`),
    letters: () => pin.fonts.map(({ family }) => family).join(', '),
    engine: () => [
      entry('GNU General Public License, version 3', read('licences/GPL-3.0.txt')),
      entry('Mozilla Public License, version 2.0', read('licences/MPL-2.0.txt')),
      entry('SIL Open Font License, version 1.1', read('licences/OFL-1.1.txt')),
    ].join('\n'),
  }
  return read('licences/page.html').replaceAll(/<!-- (\w+) -->/g, (_, part) => {
    const make = parts[part]
    if (make === undefined) throw new Error(`licences/page.html asks for “${part}”`)
    return make()
  })
}

/** @returns {import('vite').Plugin} */
export function licences() {
  return {
    name: 'licences',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'licences.html', source: licencesPage(this.getModuleIds()) })
    },
  }
}
