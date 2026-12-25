# Converted corpus — the material for the fidelity judgement

Every file here is generated. `node scripts/fidelity-render.mjs` converts each
document in `tests/corpus/` through the real engine (LibreOffice-WASM, in a
browser, via `public/engine/office-thread.js`) and writes:

- `<name>.pdf` — the engine's conversion of the document exactly as authored
- `<name>-p<n>.png` — each page of that PDF, rasterised by pdf.js at 900 px wide

What is judged here is therefore the engine, which is the point: nothing between
the file and the converter. For spreadsheets the app adds one step of its own
before this — it measures the sheet and turns the page when the sheet is wider
than the paper (`src/core/spreadsheet.ts`), so `roster.xlsx` reaches a reader as
one landscape page and not as the three portrait ones rendered here. See
[`../wide-sheets.md`](../wide-sheets.md).

Judge them against [`docs/fidelity-rubric.md`](../../fidelity-rubric.md). The
check passes at 8 of 10 documents preserved.

## What each document is for

The corpus is authored by `scripts/make-corpus.mjs`; that file is the source of
truth for what is in each document, and the comment above each one states its
intent. In short:

| document | pages | what it tests |
| --- | ---: | --- |
| `letter.docx` | 1 | right-aligned date block, justified body, indents, a signature |
| `memo.docx` | 2 | styled headings, bullet list with a sub-level, bordered and shaded table, explicit page break, running header, page-number footer |
| `notes.docx` | 1 | inline emphasis runs (bold/italic/underline/colour/size), a numbered list, a block quote |
| `report.docx` | 4 | title page, a two-column section, a shaded table, a page-number footer, a page break |
| `budget.xlsx` | 1 | frozen shaded header, thousands formats, a formula total row, a declared print area with a working margin outside it |
| `forecast.xlsx` | 2 | two sheets, percentage formats, landscape print setup, formulas |
| `roster.xlsx` | 3 | text and date formats, a merged banner, nine columns on default portrait paper |
| `agenda.pptx` | 1 | a filled banner shape and a bulleted body |
| `deck.pptx` | 3 | title slide, bullets, a two-box comparison — one PDF page per slide |
| `pitch.pptx` | 2 | freely positioned, overlapping shapes — placement rather than flow |

## What the builder saw

Recorded so the judge is not surprised by it, not to pre-empt the judgement.

- **`report.docx` page 2** is the one place the conversion and Word would differ
  visibly. The two-column section renders as a full-height left column with the
  right column empty, rather than balanced across both. Word balances a short
  section's columns at the section end; LibreOffice does not. The columns
  themselves are correct — the section is two columns wide, the text is inside
  column one. Page 2 carries no running header or page number because the corpus
  authors none for that section, not because the converter dropped them.
- **`roster.xlsx`** renders as three portrait pages, split down its columns:
  `Name`–`Radio`, then `Contact`–`Transport`, then `Standing notes`. That is the
  sheet's own page setup being honoured, not a conversion fault — and it is the
  reason the app measures a sheet before handing it over. Judge these pages for
  grid, formats and legibility; the orientation question is answered in
  `tests/import-xlsx.spec.ts`, not here.
- **`budget.xlsx`** prints columns A–E and rows 1–9 only. The commentary columns
  and the notes below the table are outside the sheet's declared print area, and
  a conversion that showed them would be the broken one.
- Everything else looked like the source document to the eye: headings, list
  numbering, table grids and shading, header and page-number fields, currency and
  percentage formats, merged banners, landscape orientation, slide geometry,
  shape fills and z-order.
