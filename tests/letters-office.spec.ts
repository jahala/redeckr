/** Office files in the scripts that the converter has no letters of its own for.
 *
 *  Each word below gets a page to itself. The page is then compared with the
 *  same word drawn by Chromium in the same font: a letter that is missing, a box
 *  in its place, or a vowel sign that got lost puts more or less ink on it. The
 *  words are from the Universal Declaration of Human Rights. The Khmer and
 *  Burmese ones are those that LibreOffice breaks when it is left to itself. */
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright'
import { afterAll, beforeAll, expect, it } from 'vitest'
import {
  addFiles,
  droppedFile,
  exportedPdf,
  openApp,
  refusals,
  startApp,
  type ServedApp,
} from './app-harness'
import { fixtureBytes, holdsText } from './helpers'
import { listen } from '../scripts/static-server.mjs'
import { docx, pptx, rtf, SIZE, xlsx } from './word-files'

const WORDS: ReadonlyArray<readonly [font: string, ...words: string[]]> = [
  ['NotoSansThai-Regular.ttf', 'เกียรติศักดิ์', 'วัตถุประสงค์'],
  ['NotoSansBengali-Regular.ttf', 'ব্যক্তিনির্বিশেষে', 'অস্বায়ত্বশাসিত'],
  ['NotoSansTamil-Regular.ttf', 'சீற்றத்திற்குள்ளாக்கியுள்ள'],
  ['NotoSansTelugu-Regular.ttf', 'ఆస్వాయత్తశాసకక్షేత్రముగను'],
  ['NotoSansGujarati-Regular.ttf', 'મહત્ત્વાકાંક્ષા', 'સ્વાતંત્ર્યમાં'],
  ['NotoSansGurmukhi-Regular.ttf', 'ਪੁਨਰਵਿਸ਼ਵਾਸ', 'ਪ੍ਰਭਾਵਸ਼ਾਲੀ'],
  ['NotoSansKannada-Regular.ttf', 'ಅಭಿವೃದ್ಧಿಗೊಳಿಸುವುದನ್ನು'],
  ['NotoSansMalayalam-Regular.ttf', 'അതിപ്രധാനമാണെന്നിരിക്കുന്നതിനാലും'],
  ['NotoSansSinhala-Regular.ttf', 'ප්‍රජාතන්ත්‍රවාදී', 'අයිතිවාසිකම්වලින්'],
  ['NotoSansEthiopic-Regular.ttf', 'በወንድማማችነት'],
  ['NotoSerifTibetan-Regular.ttf', 'བརྟེནནས', 'ཚོགསཀྱི'],
]
const KHMER = ['NotoSansKhmer-Regular.ttf', 'ជ្រៀតជ្រែក', 'ប្រើប្រាស់', 'ព្រមព្រៀង', 'ត្រឹមត្រូវ'] as const
const BURMESE = ['NotoSansMyanmar-Regular.ttf', 'အားလျော်စွာ', 'ပူးပေါင်း', 'စီးပွားရေး', 'သော်လည်းကောင်း'] as const
const JAPANESE = ['NotoSansJP-Regular.otf', '人間が専制', '法の支配', '直す'] as const
const KOREAN = ['NotoSansKR-Regular.otf', '우호관계의', '발전을'] as const
const TRADITIONAL = ['NotoSansTC-Regular.otf', '人權受法治的保護', '直接'] as const
const SIMPLIFIED = ['NotoSansSC-Regular.otf', '对人权的无视', '直接'] as const

/** How much the ink on a page may differ from Chromium's, as a share of it. */
const LEEWAY = 0.02

let app: ServedApp
/** One tab for all, as for somebody who adds many files. The fonts change from
 *  one to the next, so this is also a tab that starts the converter often. */
let tab: Page
/** How many pages are on the board. */
let carried = 0
/** What was exported last. */
let board: Uint8Array | null = null
/** Whether the board holds letters of this font. */
const holdsFont = async (font: string): Promise<boolean> => board !== null && holdsText(board, font.replace(/\..*/, ''))
let raster: Awaited<ReturnType<typeof listen>>

beforeAll(async () => {
  app = await startApp({ engine: true })
  tab = await openApp(await app.browser.newContext(), app.origin)
  raster = await listen([fileURLToPath(new URL('..', import.meta.url))])
}, 120_000)

afterAll(async () => {
  raster?.server.closeAllConnections()
  raster?.server.close()
  await app?.stop()
})

/** Pixels to a point, when pages are measured. */
const SCALE = 3

/** Run `body` in a page that has `inkOf(canvas)`, how dark it is all together, and
 *  `coloursOf(canvas)`, how many of its pixels are not grey. */
async function measured(body: string): Promise<number[]> {
  const page = await app.browser.newPage()
  try {
    await page.goto(`${raster.origin}/scripts/fidelity-raster.html`)
    return await page.evaluate(`(async () => {
      const inkOf = (canvas) => {
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        let sum = 0
        for (let at = 0; at < data.length; at += 4) sum += 765 - data[at] - data[at + 1] - data[at + 2]
        return sum
      }
      const coloursOf = (canvas) => {
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        let count = 0
        for (let at = 0; at < data.length; at += 4) if (Math.max(data[at], data[at + 1], data[at + 2]) - Math.min(data[at], data[at + 1], data[at + 2]) > 60) count += 1
        return count
      }
      const white = (width, height) => {
        const canvas = Object.assign(document.createElement('canvas'), { width, height })
        const context = canvas.getContext('2d')
        context.fillStyle = '#fff'
        context.fillRect(0, 0, width, height)
        context.fillStyle = '#000'
        return canvas
      }
      ${body}
    })()`)
  } finally {
    await page.close()
  }
}

/** What to run to measure every page of a PDF after the first `before`, drawn by
 *  pdf.js as the app does. */
const onPages = (pdf: Uint8Array, before: number, measure: 'inkOf' | 'coloursOf'): string => `
  const pdfjs = await import('/node_modules/pdfjs-dist/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
  const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob('${Buffer.from(pdf).toString('base64')}'), (c) => c.charCodeAt(0)) }).promise
  const found = []
  for (let number = ${before + 1}; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number)
    const viewport = page.getViewport({ scale: ${SCALE} })
    const canvas = white(Math.round(viewport.width), Math.round(viewport.height))
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    found.push(${measure}(canvas))
  }
  return found`

/** The ink that Chromium puts down for each word in this font. */
const inkInChromium = (font: string, words: readonly string[]): Promise<number[]> => measured(`
  document.fonts.add(await new FontFace('Wanted', 'url(/public/engine/fonts/${font})').load())
  return ${JSON.stringify(words)}.map((word) => {
    const canvas = white(${SIZE * SCALE * 30}, ${SIZE * SCALE * 4})
    const context = canvas.getContext('2d')
    context.font = '${SIZE * SCALE}px Wanted'
    context.fillText(word, ${SIZE * SCALE}, ${SIZE * SCALE * 2})
    return inkOf(canvas)
  })`)

/** Put a file through the app, and measure the pages it became. */
async function inkThroughTheApp(name: string, bytes: Uint8Array): Promise<number[]> {
  await addFiles(tab, [droppedFile(name, bytes)])
  expect(await refusals(tab), name).toEqual([])
  board = await exportedPdf(tab)
  const ink = await measured(onPages(board, carried, 'inkOf'))
  carried += ink.length
  return ink
}

async function expectDrawn(name: string, bytes: Uint8Array, groups: ReadonlyArray<readonly [font: string, ...words: string[]]>): Promise<void> {
  const wanted = (await Promise.all(groups.map(([font, ...words]) => inkInChromium(font, words)))).flat()
  const ink = await inkThroughTheApp(name, bytes)
  expect(ink, `${name}: a page for each word`).toHaveLength(wanted.length)
  const words = groups.flatMap(([, ...own]) => own)
  const off = words.map((word, index) => [word, Math.round(((ink[index] ?? 0) / (wanted[index] ?? 0) - 1) * 100)] as const)
  expect(off.filter(([, by]) => Math.abs(by) > LEEWAY * 100), `${name}: ink that differs, in percent`).toEqual([])
}

it('draws eleven scripts in one Word file', async () => {
  await expectDrawn('scripts.docx', docx(WORDS.flatMap(([, ...words]) => words)), WORDS)
})

const FORMATS = [
  ['Word', 'docx', docx],
  ['Excel', 'xlsx', xlsx],
  ['PowerPoint', 'pptx', pptx],
  ['rich text', 'rtf', rtf],
] as const

it.each(FORMATS)('keeps every sign of Khmer and Burmese in %s', async (_, extension, write) => {
  for (const [font, ...words] of [KHMER, BURMESE]) {
    await expectDrawn(`words.${extension}`, write(words), [[font, ...words]])
  }
})

it('leaves the text alone when a font is only for the mark of a list', async () => {
  const [font, ...words] = KHMER
  await expectDrawn('list.docx', docx(words, 'en-US', 'မ'), [[font, ...words]])
})

it('draws Chinese, Japanese and Korean, each in its own shapes', async () => {
  for (const [name, bytes, [font, ...words]] of [
    ['ja.docx', docx(JAPANESE.slice(1)), JAPANESE],
    ['ko.rtf', rtf(KOREAN.slice(1)), KOREAN],
    ['tw.pptx', pptx(TRADITIONAL.slice(1), 'zh-TW'), TRADITIONAL],
    ['cn.xlsx', xlsx(SIMPLIFIED.slice(1)), SIMPLIFIED],
  ] as const) {
    // The shapes differ in a stroke here and there, which is too little ink to
    // see. The name of the font inside the PDF says which ones were used.
    expect(await holdsFont(font), `${font} before ${name}`).toBe(false)
    await expectDrawn(name, bytes, [[font, ...words]])
    expect(await holdsFont(font), `${font} after ${name}`).toBe(true)
  }
})

/** LibreOffice alone drops the words beside an emoji, and prints three scripts in
 *  a row on top of each other. */
it.each(FORMATS)('draws a line in several scripts whole in %s', async (_, extension, write) => {
  const lines = [['日本の', '😀'], ['😀', 'हिन्दी'], ['தமிழ்', 'বাংলা', 'हिन्दी'], ['ខ្មែរ', 'မြန်မာ', '한국어']]
  const parts = [...new Set(lines.flat())]
  const ink = await inkThroughTheApp(`lines.${extension}`, write([...parts, ...lines.map((line) => line.join(' '))]))
  expect(ink).toHaveLength(parts.length + lines.length)
  lines.forEach((line, index) => {
    const together = ink[parts.length + index] ?? 0
    const apart = line.reduce((sum, part) => sum + (ink[parts.indexOf(part)] ?? 0), 0)
    expect(Math.abs(together / apart - 1), `${line.join(' ')} against its parts`).toBeLessThan(LEEWAY)
  })
})

it('does so in the formats from before 2007 too', async () => {
  // Written by LibreOffice, from the files above. Microsoft's own may differ.
  for (const name of ['khmer.doc', 'khmer.xls', 'khmer.ppt']) {
    await expectDrawn(name, fixtureBytes(name), [[KHMER[0], 'ជ្រៀតជ្រែក', 'ត្រឹមត្រូវ']])
  }
})

it('draws emoji in colour, and flags as flags', async () => {
  const before = carried
  await addFiles(tab, [droppedFile('emoji.docx', docx(['😀', '🇳🇴', '👍🏽', '❤️']))])
  expect(await refusals(tab)).toEqual([])
  board = await exportedPdf(tab)
  const colours = await measured(onPages(board, before, 'coloursOf'))
  carried += colours.length
  expect(colours, 'a page for each').toHaveLength(4)
  expect(Math.min(...colours), 'pixels in colour').toBeGreaterThan(1000)
  expect(await holdsFont('NotoColorEmoji.ttf')).toBe(true)
})
