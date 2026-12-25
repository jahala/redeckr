/** The plan the core makes for a sheet, before the engine sees it.
 *
 *  This is where the numbers are exact and the general claim lives: the same
 *  measurement, run on the same file with one fact changed, has to change its
 *  mind. tests/import-xlsx.spec.ts holds that the engine follows the plan. */
import { describe, expect, it } from 'vitest'
import { fitSpreadsheetToPaper, type SheetPaper } from '../src/core/spreadsheet'
import { corpusBytes, withPart } from './helpers'

async function planFor(bytes: Uint8Array): Promise<readonly SheetPaper[]> {
  return (await fitSpreadsheetToPaper(bytes)).sheets
}

function sheet(sheets: readonly SheetPaper[], name: string): SheetPaper {
  const found = sheets.find((paper) => paper.name === name)
  if (found === undefined) throw new Error(`no sheet “${name}” in the plan: ${sheets.map((s) => s.name).join(', ')}`)
  return found
}

describe('the sheet-to-paper plan', () => {
  it('measures the print area the author declared, not the cells in use', async () => {
    const [q1q3] = await planFor(corpusBytes('budget.xlsx'))

    // The used range runs out to column H — well past what A4 portrait holds.
    // The print range stops at E, so the page stays upright and untouched.
    expect(q1q3?.measured).toBe('print area')
    expect(q1q3?.orientation).toBe('portrait')
    expect(q1q3?.turned).toBe(false)
    expect(q1q3?.scaledToFit).toBe(false)
    expect(q1q3?.contentWidth).toBeLessThan(q1q3?.printableWidth ?? 0)
  })

  it('changes its mind about that same workbook once the print area is gone', async () => {
    // The one fact removed. If the decision above came from the print range,
    // this file — identical but for the declaration — must now turn.
    const undeclared = await withPart(corpusBytes('budget.xlsx'), 'xl/workbook.xml',
      (xml) => xml.replace(/<definedNames>[\s\S]*<\/definedNames>/, ''))
    const [q1q3] = await planFor(undeclared)

    expect(q1q3?.measured).toBe('used cells')
    expect(q1q3?.orientation).toBe('landscape')
    expect(q1q3?.turned).toBe(true)
  })

  it('turns a sheet wider than the paper, and scales what is still too wide', async () => {
    const [crew] = await planFor(corpusBytes('roster.xlsx'))

    expect(crew?.measured).toBe('used cells')
    expect(crew?.orientation).toBe('landscape')
    expect(crew?.turned).toBe(true)
    // Nine columns are wider than A4 either way round, so turning alone would
    // still split the table: the sheet is scaled to the width of one page.
    expect(crew?.scaledToFit).toBe(true)
    expect(crew?.contentWidth).toBeGreaterThan(crew?.printableWidth ?? Infinity)
  })

  it('leaves alone what already fits, and what the author already turned', async () => {
    const sheets = await planFor(corpusBytes('forecast.xlsx'))

    // Authored landscape: the answer was already given, and is not second-guessed.
    expect(sheet(sheets, 'Attendance').orientation).toBe('landscape')
    expect(sheet(sheets, 'Attendance').turned).toBe(false)
    // Three narrow columns: portrait is right, so nothing happens.
    expect(sheet(sheets, 'Assumptions').orientation).toBe('portrait')
    expect(sheet(sheets, 'Assumptions').turned).toBe(false)
    expect(sheet(sheets, 'Assumptions').scaledToFit).toBe(false)
  })

  it('measures against the paper the file asks for, not against A4', async () => {
    // Widen the Assumptions sheet to 497 pt of columns: wider than A4 portrait
    // can print (494 pt), narrower than US Letter portrait (511 pt). The same
    // sheet on the two papers must reach opposite conclusions.
    const widen = (xml: string): string => xml.replace(
      /<cols>[\s\S]*?<\/cols>/,
      '<cols><col min="1" max="3" width="31.6" customWidth="1"/></cols>',
    )
    const onA4 = await withPart(corpusBytes('forecast.xlsx'), 'xl/worksheets/sheet2.xml', widen)
    const onLetter = await withPart(onA4, 'xl/worksheets/sheet2.xml',
      (xml) => xml.replace('paperSize="9"', 'paperSize="1"'))

    expect(sheet(await planFor(onA4), 'Assumptions').turned).toBe(true)
    expect(sheet(await planFor(onLetter), 'Assumptions').turned).toBe(false)
  })

  it('hands back the reader’s own file untouched when nothing needs saying', async () => {
    const bytes = corpusBytes('forecast.xlsx')
    const fitted = await fitSpreadsheetToPaper(bytes)

    expect(fitted.bytes).toBe(bytes)
  })
})
