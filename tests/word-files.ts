/** Office files with one word on each page, sheet or slide, which name no font
 *  that has its letters. The tests of scripts measure such pages. */
import { writePackage } from '../scripts/ooxml.mjs'

/** The size of the words, in points. */
export const SIZE = 28

const XML = '<?xml version="1.0" encoding="UTF-8"?>'
const OFFICE = 'http://schemas.openxmlformats.org'
const RELATIONSHIP = `${OFFICE}/officeDocument/2006/relationships`
const related = (targets: ReadonlyArray<readonly [type: string, target: string]>): string =>
  `${XML}<Relationships xmlns="${OFFICE}/package/2006/relationships">${targets.map(([type, target], index) =>
    `<Relationship Id="rId${index + 1}" Type="${RELATIONSHIP}/${type}" Target="${target}"/>`).join('')}</Relationships>`
const typed = (parts: ReadonlyArray<readonly [path: string, type: string]>): string =>
  `${XML}<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${
    parts.map(([path, type]) => `<Override PartName="${path}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`

/** A Word file with a page for each word, which names no font for it. It defines a
 *  list with this mark, and has no such list. */
export function docx(words: readonly string[], language = 'en-US', mark = '-'): Buffer {
  const page = (word: string): string => '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r>'
    + `<w:rPr><w:sz w:val="${SIZE * 2}"/><w:szCs w:val="${SIZE * 2}"/><w:lang w:eastAsia="${language}"/></w:rPr><w:t>${word}</w:t></w:r></w:p>`
  return writePackage([
    ['[Content_Types].xml', typed([['/word/document.xml', 'wordprocessingml.document.main'], ['/word/numbering.xml', 'wordprocessingml.numbering']])],
    ['_rels/.rels', related([['officeDocument', 'word/document.xml']])],
    ['word/_rels/document.xml.rels', related([['numbering', 'numbering.xml']])],
    ['word/numbering.xml', `${XML}<w:numbering xmlns:w="${OFFICE}/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="${mark}"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
    ['word/document.xml', `${XML}<w:document xmlns:w="${OFFICE}/wordprocessingml/2006/main"><w:body>${words.map(page).join('')}</w:body></w:document>`],
  ])
}

/** An Excel file with a sheet for each word. */
export function xlsx(words: readonly string[]): Buffer {
  const main = `xmlns="${OFFICE}/spreadsheetml/2006/main" xmlns:r="${RELATIONSHIP}"`
  const sheets = words.map((_, index) => `worksheets/sheet${index + 1}.xml`)
  return writePackage([
    ['[Content_Types].xml', typed([
      ['/xl/workbook.xml', 'spreadsheetml.sheet.main'],
      ['/xl/styles.xml', 'spreadsheetml.styles'],
      ...sheets.map((path) => [`/xl/${path}`, 'spreadsheetml.worksheet'] as const),
    ])],
    ['_rels/.rels', related([['officeDocument', 'xl/workbook.xml']])],
    ['xl/_rels/workbook.xml.rels', related([...sheets.map((path) => ['worksheet', path] as const), ['styles', 'styles.xml']])],
    ['xl/workbook.xml', `${XML}<workbook ${main}><sheets>${sheets.map((_, index) =>
      `<sheet name="S${index + 1}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/styles.xml', `${XML}<styleSheet ${main}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><sz val="${SIZE}"/><name val="Calibri"/></font></fonts>`
      + '<fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders>'
      + '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
    ...words.map((word, index) => [
      `xl/${sheets[index]}`,
      `${XML}<worksheet ${main}><cols><col min="1" max="1" width="60" customWidth="1"/></cols><sheetData><row r="1"><c r="A1" s="1" t="inlineStr"><is><t>${word}</t></is></c></row></sheetData></worksheet>`,
    ] as const),
  ])
}

/** A PowerPoint file with a slide for each word. */
export function pptx(words: readonly string[], language = 'en-US'): Buffer {
  const main = `xmlns:a="${OFFICE}/drawingml/2006/main" xmlns:p="${OFFICE}/presentationml/2006/main" xmlns:r="${RELATIONSHIP}"`
  const slides = words.map((_, index) => `slides/slide${index + 1}.xml`)
  const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
  return writePackage([
    ['[Content_Types].xml', typed([
      ['/ppt/presentation.xml', 'presentationml.presentation.main'],
      ...slides.map((path) => [`/ppt/${path}`, 'presentationml.slide'] as const),
    ])],
    ['_rels/.rels', related([['officeDocument', 'ppt/presentation.xml']])],
    ['ppt/_rels/presentation.xml.rels', related(slides.map((path) => ['slide', path] as const))],
    ['ppt/presentation.xml', `${XML}<p:presentation ${main}><p:sldIdLst>${slides.map((_, index) =>
      `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ...words.map((word, index) => [
      `ppt/${slides[index]}`,
      `${XML}<p:sld ${main}><p:cSld><p:spTree>${group}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Words"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
      + '<p:spPr><a:xfrm><a:off x="500000" y="500000"/><a:ext cx="8000000" cy="1000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>'
      + `<p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="${language}" sz="${SIZE * 100}"/><a:t>${word}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
    ] as const),
  ])
}

/** A rich text file with a page for each word, in letters by their numbers. It
 *  gives the size twice, because the format has one of its own for such scripts. */
export function rtf(words: readonly string[]): Buffer {
  const numbered = (word: string): string => word.split('').map((letter) => {
    const code = letter.charCodeAt(0)
    return `\\u${code > 0x7fff ? code - 0x10000 : code}?`
  }).join('')
  return Buffer.from(`{\\rtf1\\ansi\\uc1\\rtlch\\fcs1\\afs${SIZE * 2}\\ltrch\\fcs0\\fs${SIZE * 2} ${words.map(numbered).join('\\page ')}\\par}`, 'latin1')
}
