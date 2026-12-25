# Finding: does OnlyOffice x2t-WASM output PDF directly?

**Verdict: x2t-WASM does not output PDF directly — rejected as the conversion engine.**

Probed in August 2026 against CryptPad's release build
`v9.3.0+0` of [onlyoffice-x2t-wasm](https://github.com/cryptpad/onlyoffice-x2t-wasm),
booted in headless Chromium and driven exactly as CryptPad drives it in
production: a `/working` mount, a `TaskQueueDataConvert` params file, then
`ccall("main1", …)`. The probe did its one job and is no longer in the
repository; its last version is in the first commit, under `spike/x2t/`.

## Controls — the conversions x2t is known to do

| conversion | return code | bytes out | first bytes |
| --- | ---: | ---: | --- |
| memo.docx → bin | 0 | 8957 | DOCY;v5;6706;BgC |
| budget.xlsx → bin | 0 | 5521 | XLSY;v2;4129;BgG |
| deck.pptx → bin | 0 | 8505 | PPTY;v1;6368;/5Y |
| memo.docx → docx | 0 | 5194 | PK..........!.E. |
| memo.docx → txt | 0 | 1622 | ...Internal memo |

## PDF — every way the format allows asking

| conversion | return code | bytes out | first bytes |
| --- | ---: | ---: | --- |
| memo.docx → pdf | 80 | 0 | — |
| budget.xlsx → pdf | 80 | 0 | — |
| deck.pptx → pdf | 80 | 0 | — |
| memo.docx → pdf, font dir supplied | 80 | 0 | — |
| memo.docx → pdf, format id 513 | 80 | 0 | — |
| memo.docx → bin → pdf | 80 | 0 | — |

## Reading

The controls all succeed — x2t loads, parses and re-serialises every format, including the OnlyOffice editor binaries (`DOCY`/`XLSY`/`PPTY`). Every PDF request fails with the same non-zero code and produces no file, including the `bin → pdf` path. That matches how CryptPad itself uses it: in `www/common/outer/x2t.js`, a PDF conversion is only attempted when the caller supplies **both** the editor binary and a `pdf.bin` buffer, and `pdf.bin` is a page stream the sdkjs editor renders in JavaScript. x2t writes the PDF *container*; it does not lay out a document and draw it. Getting PDF out of the OnlyOffice stack in-browser therefore means shipping the whole editor, not a converter.

**Consequence for this loop.** LibreOffice-WASM (zetajs) stays the engine — it
converts all three formats to PDF on its own (`tests/convert.spec.ts`).
x2t is rejected here on capability, before licensing was ever the deciding
question, so the AGPL-3.0 posture never has to be resolved.
