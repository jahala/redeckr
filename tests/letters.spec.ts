/** Which letters a document holds, and which fonts the converter is then given.
 *
 *  The converter's own fonts cover about half of the scripts people write in.
 *  The others are fetched for the documents that need them, so what a document
 *  says has to be read before it is converted. */
import { expect, it } from 'vitest'
import { fontsFor, writingIn, type Choice, type Font, type Writing } from '../src/core/letters'
import { writePackage } from '../scripts/ooxml.mjs'
import { corpusBytes } from './helpers'

const range = (first: string, last: string): [number, number] => [first.codePointAt(0) ?? 0, last.codePointAt(0) ?? 0]
/** Latin, Greek, some symbols and the warning sign. */
const DRAWN = [0x20, 0x7e, 0xa0, 0x3ff, 0x2013, 0x2026, 0x26a0, 0x26a0]
const font = (family: string, covers: number[], role?: Font['role']): Font =>
  ({ name: `${family}.ttf`, family, bytes: 1, covers, ...(role === undefined ? {} : { role }) })

const HAN_SHARED = range('一', '丁')
const FONTS: readonly Font[] = [
  font('Thai', range('ก', '๛')),
  font('Khmer', range('ក', '៹')),
  font('Burmese', range('က', '႟')),
  font('Symbols', [0x1f5d1, 0x1f5d1], 'symbols'),
  font('Simplified', [0x3001, 0x3002, 0x3041, 0x30ff, ...HAN_SHARED, ...range('简', '简'), ...range('繁', '繁')], 'zh-Hans'),
  font('Korean', [0x3001, 0x3002, ...HAN_SHARED, ...range('가', '힣')], 'ko'),
  font('Traditional', [0x3001, 0x3002, ...HAN_SHARED, ...range('繁', '繁')], 'zh-Hant'),
  font('Japanese', [0x3001, 0x3002, 0x3041, 0x30ff, ...HAN_SHARED], 'ja'),
  font('Emoji', [0x23, 0x23, 0x30, 0x39, 0x26a0, 0x26a0, 0x2764, 0x2764, 0x1f1e6, 0x1f1ff, 0x1f5d1, 0x1f5d1, 0x1f600, 0x1f64f], 'emoji'),
]

const word = (body: string, more: ReadonlyArray<readonly [string, string]> = []): Uint8Array =>
  writePackage([['word/document.xml', `<w:document><w:body>${body}</w:body></w:document>`], ...more])
const said = (text: string): string => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
const tagged = (language: string): string => `<w:rPr><w:lang w:val="en-US" w:eastAsia="${language}"/></w:rPr>`

async function writing(bytes: Uint8Array): Promise<Writing> {
  const found = await writingIn(bytes)
  if (found === null) throw new Error('the document could not be read')
  return found
}
const chosen = async (bytes: Uint8Array): Promise<string[]> =>
  fontsFor(await writing(bytes), DRAWN, FONTS).map(({ font: { family } }) => family)

it('asks for nothing when the converter can draw it all', async () => {
  expect(await chosen(word(said('Résumé, Ελληνικά')))).toEqual([])
  // Every document of Office names Chinese and Japanese fonts, and says who wrote it.
  expect(await chosen(word(said('Plain'), [
    ['word/theme/theme1.xml', '<a:font script="Jpan" typeface="游明朝"/><a:t>一</a:t>'],
    ['word/fontTable.xml', '<w:font w:name="新細明體"/>'],
    ['docProps/core.xml', '<dc:creator>一丁</dc:creator>'],
    ['word/comments.xml', said('一')],
  ]))).toEqual([])
})

it.each(['memo.docx', 'budget.xlsx', 'deck.pptx'])('asks for nothing for %s, which is in English', async (name) => {
  const { characters, emoji } = await writing(corpusBytes(name))
  expect(emoji).toBe(false)
  expect([...characters].filter((code) => code > 0x2fff && code < 0xe000)).toEqual([])
})

it('asks for the one font that a script needs', async () => {
  expect(await chosen(word(said('ภาษาไทย')))).toEqual(['Thai'])
  expect(await chosen(word(said('ภาษาไทย ខ្មែរ')))).toEqual(['Thai', 'Khmer'])
})

it.each([
  ['a character by its number', said('&#xe20;&#3634;')],
  ['the mark of a list', '<w:lvl><w:lvlText w:val="ก"/></w:lvl>'],
  ['a watermark', '<v:shape><v:textpath style="x" string="ก"/></v:shape>'],
])('finds %s', async (_, body) => {
  expect(await chosen(word(body))).toEqual(['Thai'])
})

it('finds what stands in a header, a chart, a sheet and an OpenDocument file', async () => {
  for (const [part, xml] of [
    ['word/header1.xml', said('ก')],
    ['word/charts/chart1.xml', '<c:v>ก</c:v>'],
    ['xl/sharedStrings.xml', '<si><t>ก</t></si>'],
    ['xl/styles.xml', '<numFmt numFmtId="164" formatCode="0 &quot;ก&quot;"/>'],
    ['ppt/slides/slide1.xml', '<a:t>ก</a:t>'],
    ['ppt/diagrams/drawing1.xml', '<a:t>ก</a:t>'],
    ['content.xml', '<text:p>ก</text:p>'],
  ] as const) {
    expect(await chosen(writePackage([[part, xml]])), part).toEqual(['Thai'])
  }
})

it('ignores blanks, and signs that nothing can draw', async () => {
  expect(await chosen(word(said('a\u3000b\u200bc\uf0b7')))).toEqual([])
})

it('gives Chinese characters the shapes of the language they are in', async () => {
  const drawnFor = async (text: string, language = 'en-US') => chosen(word(tagged(language) + said(text)))
  expect(await drawnFor('一の丁'), 'kana').toEqual(['Japanese'])
  expect(await drawnFor('一 한국어'), 'hangul').toEqual(['Korean'])
  expect(await drawnFor('一丁', 'ja-JP'), 'tagged as Japanese').toEqual(['Japanese'])
  expect(await drawnFor('一丁', 'zh-TW'), 'tagged as from Taiwan').toEqual(['Traditional'])
  expect(await drawnFor('一丁', 'zh-HK'), 'tagged as from Hong Kong').toEqual(['Traditional'])
  expect(await drawnFor('一丁', 'zh-CN'), 'tagged as from China').toEqual(['Simplified'])
  expect(await drawnFor('一丁'), 'not tagged').toEqual(['Simplified'])
  // An Excel file says it by the character set of its fonts.
  expect(await chosen(writePackage([
    ['xl/sharedStrings.xml', '<si><t>一</t></si>'],
    ['xl/styles.xml', '<fonts><font><name val="x"/><charset val="136"/></font></fonts>'],
  ]))).toEqual(['Traditional'])
})

it('adds a second font for what the first one lacks', async () => {
  expect(await chosen(word(tagged('zh-TW') + said('繁简')))).toEqual(['Traditional', 'Simplified'])
  expect(await chosen(word(said('ひらがな 한국어')))).toEqual(['Japanese', 'Korean'])
})

it('draws emoji in colour, and a sign that is only sometimes one as before', async () => {
  expect(await chosen(word(said('Well done 😀')))).toEqual(['Emoji'])
  expect(await chosen(word(said('Norway 🇳🇴')))).toEqual(['Emoji'])
  expect(await chosen(word(said('Take care ⚠')))).toEqual([])
  expect(await chosen(word(said('Take care ⚠\ufe0f')))).toEqual(['Emoji'])
  expect(await chosen(word(said('Bin it \u{1f5d1}')))).toEqual(['Symbols'])
})

it('cannot read a file of the older kind, and says so', async () => {
  expect(await writingIn(new TextEncoder().encode('{\\rtf1 hello}'))).toBeNull()
})

/** What each font is to draw of a text, as the office thread looks for it. */
async function drawnBy(text: string): Promise<Record<string, string[]>> {
  const choices: readonly Choice[] = fontsFor(await writing(word(said(text))), DRAWN, FONTS)
  return Object.fromEntries(choices.map(({ font: { family }, pattern }) =>
    [family, Array.from(text.matchAll(new RegExp(pattern, 'gu')), ([found]) => found)]))
}

it('says which words are for which font, with the blanks between them and without the rest', async () => {
  expect(await drawnBy('Go: ภาษาไทย ภาษา 12 ก')).toEqual({ Thai: ['ภาษาไทย ภาษา', 'ก'] })
  expect(await drawnBy('ภาษา ខ្មែរ မြန်မာ')).toEqual({ Thai: ['ภาษา'], Khmer: ['ខ្មែរ'], Burmese: ['မြန်မာ'] })
  // The joiner at the end changes the letter before it.
  expect(await drawnBy('ก\u200d, ก\u200cก')).toEqual({ Thai: ['ก\u200d', 'ก\u200cก'] })
})

it('takes an emoji whole, with everything that belongs to it', async () => {
  for (const emoji of ['😀', '👍🏽', '❤️', '1️⃣', '🇳🇴', '👩‍💻', '👩‍❤️‍👩', '😀👍🏽']) {
    expect(await drawnBy(`1 a ${emoji} 2 ⚠`), emoji).toEqual({ Emoji: [emoji] })
  }
})

it('says what kind of script a font is for, as LibreOffice sorts them', async () => {
  const kinds = fontsFor(await writing(word(said('ก 一 😀 \u{1f5d1}'))), DRAWN, FONTS).map(({ font: { family }, kind }) => [family, kind])
  expect(Object.fromEntries(kinds)).toEqual({ Thai: 'Complex', Simplified: 'Asian', Emoji: 'any', Symbols: 'any' })
})
