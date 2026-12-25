# A wide sheet on portrait paper — measured, not guessed

What happens to a spreadsheet that is wider than the page, and why the app does
not leave the question to the engine. Recorded while closing the two code checks
of [import-xlsx](../tend/import-xlsx.tend.html); the judgment itself lives in
`src/core/spreadsheet.ts` and is held by `tests/spreadsheet.spec.ts` and
`tests/import-xlsx.spec.ts`.

## What the engine does with the file as it stands

`tests/corpus/roster.xlsx` is nine columns of crew detail — 168 characters of
column width, about 882 pt — on a sheet whose page setup is the default
portrait. A4 portrait can print 494 pt between its margins. Converted exactly as
authored, LibreOffice produces **three portrait pages**, split down the columns:

| page | what is on it |
| --- | --- |
| 1 | `Name`, `Role`, `Call time`, `Starts`, `Radio` |
| 2 | `Contact`, `Meal`, `Transport` |
| 3 | `Standing notes` |

This is not a fault in the engine. It is what the file asks for, and it is what
Excel prints too: nothing is dropped, and a reader with all three pages could in
principle reassemble the table. But a row of a board pack that arrives in three
pieces is a row nobody reads, and the two halves of it never meet again.

Two further things fall out of the split, both worth knowing before judging a
converted sheet:

- **A merged range is cut at the break.** A banner merged across all nine
  columns was printed as `Crew roster — printworks,` on page 1 and
  `— printworks, September 2026` on page 2 — clipped on the first, restarted on
  the second. The corpus banner therefore spans the first five columns, so the
  fixture measures the split rather than this side effect of it.
- **Column headers do not follow the columns.** Only the sheet's frozen header
  *rows* repeat; page 3 carries `Standing notes` with no names beside it.

## What the app does instead

Before the engine sees a workbook, `fitSpreadsheetToPaper` measures what will
actually be printed and, if it will not fit the page upright, turns the page —
and scales the sheet to one page wide when even landscape is too narrow. The
same roster then converts to **one landscape A4 page** carrying every column.

What gets measured is the print area when the file declares one, and only then
the cells in use. The distinction is not cosmetic: `tests/corpus/budget.xlsx`
keeps a working margin of private commentary in columns F–H and notes in rows
11–13, outside its declared print area of `A1:E9`. Measuring the used range
would turn a portrait table sideways to make room for material that is never
printed at all.

## Where this shows up elsewhere

- `docs/findings/fidelity/` is rendered from the corpus **as authored**, through
  the engine alone — the app's paper decision is not applied there, because
  those artifacts exist to judge the engine. `roster.xlsx` therefore appears
  in them as three portrait pages.
- `scripts/ooxml.mjs` derives what a faithful conversion must contain, and for a
  workbook that declares a print area it now expects only what the print area
  encloses. Text the author excluded from printing is not missing from the PDF —
  it was never asked for.
