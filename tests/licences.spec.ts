/** Whoever is given a copy of a program must be given its licence with it. The
 *  build writes one page with all of them, and the app links to it. */
import { readFile } from 'node:fs/promises'
import { beforeAll, expect, it } from 'vitest'
import enginePin from '../scripts/engine-pin.json' with { type: 'json' }
import { buildApp, type BuiltApp } from './app-harness'

let built: BuiltApp
let page: string

beforeAll(async () => {
  built = await buildApp()
  page = Buffer.from(built.get('/licences.html') ?? []).toString()
}, 60_000)

/** Text the way it stands in the page. */
const inHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

it.each([
  'pdf-lib', '@pdf-lib/standard-fonts', '@pdf-lib/upng', 'pako', 'tslib',
  'pdfjs-dist', '@neslinesli93/qpdf-wasm', 'zetajs',
])('holds the licence of %s', async (name) => {
  const folder = new URL(`../node_modules/${name}/`, import.meta.url)
  const { version } = JSON.parse(await readFile(new URL('package.json', folder), 'utf8')) as { version: string }
  expect(page).toContain(`${name} ${version}`)
  const text = await Promise.any(['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((file) => readFile(new URL(file, folder), 'utf8')))
  expect(page).toContain(inHtml(text.trim()))
})

it('holds what the converter asks for: its licences, its source and that it has no warranty', async () => {
  for (const file of ['JBIG2', 'OPENJPEG', 'PDFJS_JBIG2', 'PDFJS_OPENJPEG']) {
    expect(page).toContain(inHtml((await readFile(new URL(`../node_modules/pdfjs-dist/wasm/LICENSE_${file}`, import.meta.url), 'utf8')).trim()))
  }
  for (const file of ['GPL-3.0', 'MPL-2.0', 'OFL-1.1', 'inside-qpdf-wasm']) {
    expect(page).toContain(inHtml((await readFile(new URL(`../licences/${file}.txt`, import.meta.url), 'utf8')).trim()))
  }
  expect(page).toMatch(/no warranty/i)
  expect(page).toContain('https://github.com/allotropia/qtbase')
  expect(page).toContain('https://git.libreoffice.org/core')
  expect(enginePin.fonts.filter(({ family }) => !page.includes(family))).toEqual([])
})

it('holds the licences of the typefaces', async () => {
  expect(page).toContain('Copyright 2023 The Schibsted-Grotesk Project Authors')
  expect(page).toContain('Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic)')
})

it('carries the name reDeckr, and no older one, in everything that is built', () => {
  expect(page).toContain('<title>Licences · reDeckr</title>')
  const old = [...built].filter(([path, bytes]) => /unifie[rd]|decke[r]/i.test(path + Buffer.from(bytes).toString('latin1')))
  expect(old.map(([path]) => path)).toEqual([])
})

it('is linked from the app, and takes nothing from another site', () => {
  expect(Buffer.from(built.get('/index.html') ?? []).toString()).toContain('href="licences.html"')
  expect(page).not.toMatch(/<(?:link|script|img)[^>]+(?:src|href)="https?:/)
})
