/** Which letters a document holds, and which fonts can draw them.
 *
 *  The converter has fonts of its own for Latin, Greek, Cyrillic, Arabic, Hindi
 *  and some more. Everything else would come out as empty boxes. The fonts for
 *  that are fetched when a document needs them, so this module reads what a
 *  document says, before it is converted, and picks the fonts. It knows no font
 *  by itself: which ones there are, and what each can draw, is passed in. */
import { inflate, readZipEntries } from './zip'

/** Characters by number, in order: first and last of a run, first and last of
 *  the next. */
export type Ranges = readonly number[]

export type Font = {
  /** The file. */
  readonly name: string
  readonly family: string
  readonly bytes: number
  readonly covers: Ranges
  /** What it is chosen for beyond the characters in it. Chinese, Japanese and
   *  Korean share characters and draw them differently. */
  readonly role?: 'ja' | 'ko' | 'zh-Hans' | 'zh-Hant' | 'emoji' | 'symbols'
}

/** A font for a document, and what in the document it is for. */
export type Choice = {
  readonly font: Font
  /** Finds the text to draw in it: a regular expression that JavaScript and
   *  LibreOffice both read. */
  readonly pattern: string
  /** Finds one character of it. */
  readonly sign: string
  /** LibreOffice keeps three fonts for every text, for three kinds of script. */
  readonly kind: 'Asian' | 'Complex' | 'any'
}

/** What a document says, as far as choosing fonts goes. */
export type Writing = {
  /** Every character beyond plain ASCII, by number. */
  readonly characters: ReadonlySet<number>
  /** The languages it says it is in, in lower case, such as "zh-tw". Looked for
   *  only when there are Chinese characters. */
  readonly languages: ReadonlySet<string>
  /** Whether something in it is meant to be a picture in colour. */
  readonly emoji: boolean
}

/** Parts whose text is not printed: who made the file, comments, notes to
 *  slides, and the fonts that every theme names for every script. */
const NOT_PRINTED = /^(?:docProps|customXml|META-INF)\/|^(?:meta|settings)\.xml$|\/(?:theme|glossary|notesSlides|notesMasters|handoutMasters|threadedComments)\/|\/comments[^/]*\.xml$/

/** Every tag but the few that hold printed text in an attribute: the mark of a
 *  list, a watermark, a number format, and the name of a sheet. */
const TAGS = /<(?!(?:w:lvlText|a:buChar|v:textpath|numFmt|sheet|table:table|text:list-level-style-(?:bullet|number))\s)[^>]*>/g
const BY_NUMBER = /&#(?:x([0-9a-f]+)|(\d+));/gi

/** How a document names a language: Word, PowerPoint, OpenDocument, and Excel,
 *  which has only the character set of a font. */
const LANGUAGE = /\b(?:w:eastAsia|lang|altLang)="([a-z]{2,3}-[a-z-]+)"|style:language-asian="([a-z]+)"(?:[^>]*?style:country-asian="([a-z]+)")?|<charset val="(\d+)"/gi
const BY_CHARSET: Readonly<Record<string, string>> = { 128: 'ja-jp', 129: 'ko-kr', 134: 'zh-cn', 136: 'zh-tw' }

const HAN = /\p{Script=Han}/u
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const HANGUL = /\p{Script=Hangul}/u
/** Drawn in colour by itself, or because the sign after it asks for that. */
const EMOJI = /\p{Emoji_Presentation}|\ufe0f/u
/** An emoji: a sign that is one by itself, or because the sign after it asks. And
 *  one or more in a row, each with the signs that belong to it: a number in
 *  a box, a colour of skin, the regions that make a flag, and people joined into
 *  a family. */
const EMOJI_SIGN = '(?:\\p{Emoji_Presentation}|\\p{Emoji}\ufe0f)'
const EMOJI_PATTERN = `(?:${EMOJI_SIGN}(?:[\ufe0f\u20e3\\p{Emoji_Modifier}]|\u200d\\p{Emoji})*)+`
/** Signs without a shape of their own that change the letters around them. */
const JOINERS = '\u200b-\u200d\ufe00-\ufe0f'
/** Blanks, signs that only steer others, and the numbers left free for anyone's
 *  use, which only the font a document names can draw. */
const NOTHING_TO_DRAW = /[\s\p{Default_Ignorable_Code_Point}\p{Co}\p{Cc}]/u

/** Whether a part can hold anything but plain ASCII. Most of a large workbook is
 *  numbers, and this is much faster than reading them as text. */
function isBeyondAscii(bytes: Uint8Array): boolean {
  for (let at = 0; at < bytes.length; at += 1) {
    const byte = bytes[at] as number
    if (byte > 0x7f || (byte === 0x26 && bytes[at + 1] === 0x23)) return true // "&#"
  }
  return false
}

/** What an office file says, or null when it is not a package of XML parts this
 *  can read, as the formats from before 2007 are not. */
export async function writingIn(document: Uint8Array): Promise<Writing | null> {
  const entries = await readZipEntries(document)
  if (entries === null) return null
  const printed = entries.filter(({ name }) => name.endsWith('.xml') && !NOT_PRINTED.test(name))
  const characters = new Set<number>()
  let emoji = false
  for (const entry of printed) {
    const bytes = await inflate(entry)
    if (bytes === null || !isBeyondAscii(bytes)) continue
    const text = new TextDecoder().decode(bytes).replace(TAGS, ' ')
      .replace(BY_NUMBER, (_, hex: string | undefined, decimal: string) => {
        const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16)
        return code <= 0x10ffff ? String.fromCodePoint(code) : ' '
      })
    emoji ||= EMOJI.test(text)
    for (const character of text) {
      const code = character.codePointAt(0) as number
      if (code > 0x7f) characters.add(code)
    }
  }

  const languages = new Set<string>()
  if (HAN.test(together(characters))) {
    for (const entry of printed) {
      const bytes = await inflate(entry)
      if (bytes === null) continue
      for (const [, tag, language, country, charset] of new TextDecoder().decode(bytes).matchAll(LANGUAGE)) {
        const name = tag ?? (language === undefined ? BY_CHARSET[charset ?? ''] : `${language}-${country ?? ''}`)
        if (name !== undefined) languages.add(name.toLowerCase())
      }
    }
  }
  return { characters, languages, emoji }
}

/** All the characters, each once, as text to search. */
function together(characters: Writing['characters']): string {
  return [...characters].map((code) => String.fromCodePoint(code)).join('')
}

/** Whether `code` is in one of the runs. They are in order, so by halving. */
function has(ranges: Ranges, code: number): boolean {
  let low = 0
  let high = ranges.length / 2 - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (code < (ranges[middle * 2] as number)) high = middle - 1
    else if (code > (ranges[middle * 2 + 1] as number)) low = middle + 1
    else return true
  }
  return false
}

/** Whose shapes the Chinese characters of a document should have, or null when
 *  it holds nothing of the kind. */
function eastAsian({ characters, languages }: Writing): Font['role'] | null {
  const all = together(characters)
  if (KANA.test(all)) return 'ja'
  if (HANGUL.test(all)) return 'ko'
  if (!HAN.test(all)) return null
  const chinese = [...languages].filter((language) => language.startsWith('zh'))
  if (chinese.length > 0) return chinese.every((language) => /^zh-(?:tw|hk|mo|hant)/.test(language)) ? 'zh-Hant' : 'zh-Hans'
  if (languages.has('ja-jp')) return 'ja'
  return languages.has('ko-kr') ? 'ko' : 'zh-Hans'
}

/** Finds words made of these characters, and the blanks between them. None of them
 *  means something else in a pattern, because none is ASCII. */
function patternsOf(codes: readonly number[]): Pick<Choice, 'pattern' | 'sign'> {
  const own = codes.map((code) => String.fromCodePoint(code)).join('')
  const word = `[${own}][${own}${JOINERS}]*`
  return { pattern: `${word}(?:[ \u00a0]+${word})*`, sign: `[${own}]` }
}

function kindOf({ role }: Font): Choice['kind'] {
  if (role === undefined) return 'Complex'
  return role === 'emoji' || role === 'symbols' ? 'any' : 'Asian'
}

/** The fonts to give the converter for this document, and no more than it needs,
 *  because a font that is there may be used where it was not wanted.
 *  `drawn` is what the converter can draw without any. */
export function fontsFor(writing: Writing, drawn: Ranges, fonts: readonly Font[]): readonly Choice[] {
  const missing = new Set([...writing.characters].filter(
    (code) => !has(drawn, code) && !NOTHING_TO_DRAW.test(String.fromCodePoint(code)),
  ))
  const inColour = writing.emoji ? fonts.find((font) => font.role === 'emoji') : undefined
  if (inColour !== undefined) {
    for (const code of missing) if (/\p{Emoji_Presentation}/u.test(String.fromCodePoint(code))) missing.delete(code)
  }
  const role = eastAsian(writing)
  const others = fonts.filter((font) => font !== inColour)
  const choices: Choice[] = []
  for (const font of [...others.filter((other) => other.role === role), ...others.filter((other) => other.role !== role)]) {
    const own = [...missing].filter((code) => has(font.covers, code))
    if (own.length === 0) continue
    for (const code of own) missing.delete(code)
    choices.push({ font, ...patternsOf(own), kind: kindOf(font) })
  }
  // Last, because a sign followed by “in colour” is also a sign.
  if (inColour !== undefined) choices.push({ font: inColour, pattern: EMOJI_PATTERN, sign: EMOJI_SIGN, kind: 'any' })
  return choices
}
