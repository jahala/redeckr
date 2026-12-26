# Architecture

reDeckr is one static page. There is no server, no account and no stored data. This page says which parts there are, what each may depend on, and where each kind of logic lives. Why it is so is in [decisions.md](decisions.md); how to work on it is in [engineering.md](engineering.md).

## The parts

| Part | Does | May depend on |
|---|---|---|
| `src/core/` | Turns file bytes into pages, keeps their order, writes the PDF. Pure functions, no page and no network. | pdf-lib |
| `src/engine/` | Starts LibreOffice with the fonts a document needs, and sends it documents. | `src/core/letters.ts` |
| `public/engine/office-thread.js` | Runs inside the engine: opens a document, says which text is for which font, and stores it as PDF. | zetajs |
| `src/unlock/` | Takes the encryption off a PDF that opens without a password. | qpdf, the types of `src/core/` |
| `src/form-letters/` | Puts a font into a PDF for form answers with letters that pdf-lib does not have, such as “ł” or “Ж”. | Noto Sans, the types of `src/core/` |
| `src/ui/` | The page: buttons, thumbnails, keyboard, dragging, messages. | `src/core/`, `src/engine/lazy.ts`, `src/unlock/lazy.ts`, `src/form-letters/lazy.ts` |
| `src/sw.js` | Keeps the app working offline. | nothing |

The app is put together in one place, `src/ui/main.ts`. All state that changes lives there too: the pages, what is being dragged, and what the app is busy with.

## From a file to a PDF

1. `src/core/load.ts` looks at the first bytes of a file to see what it is. It answers with a source, or with a reason a person can read. It never throws. It opens a PDF with `src/core/open-pdf.ts`, as the export does later, so both find the same pages. A PDF that is encrypted and opens without a password goes through qpdf, which is passed in as a parameter like the converter below.
2. An office file goes through a converter first. The converter is passed in as a parameter, so the core does not know that LibreOffice exists. For a spreadsheet, `src/core/spreadsheet.ts` first turns or scales a page that is too narrow for what will be printed ([wide sheets](findings/wide-sheets.md)).
3. `src/core/assembly.ts` holds one list of pages. The order on screen, the order in the list and the order in the file are the same thing.
4. `src/core/export.ts` walks that list. It copies PDF pages as they are and never draws them again. `src/core/copy-pages.ts` sees to it that a page brings nothing from the pages that were removed, and that links lead to the pages that stay. `src/core/outline.ts` takes over the bookmarks of those pages. Both ask `src/core/places.ts` where a link or a bookmark leads. Form fields whose drawing is missing or out of date are drawn before the copy (`src/core/draw-fields.ts`), in Helvetica or in a font that is passed in as a parameter. An image gets a page of its own (`src/core/image-page.ts`): upright, one pixel to one point, and never larger than A4.

## What is downloaded, and when

The build is split by when a visitor needs each part.

| Address, from the page | Holds | Fetched | Kept |
|---|---|---|---|
| `/`, `/assets/` | the page, its code, its font, pdf-lib | on the first visit, the page first and the rest after it | fetched again when there is a network; the copy is for offline use |
| `/lazy/` | pdf.js, which draws thumbnails | when the first thumbnail is drawn | yes |
| `/lazy/` | what pdf.js reads scans with: JPEG 2000, JBIG2 and fax | when the first such scan is shown | yes |
| `/lazy/` | qpdf, which opens protected PDFs | when the first one is added | yes |
| `/lazy/` | Noto Sans, for answers in forms | when a PDF is exported with an answer that needs it | yes |
| `/engine/lowa/` | LibreOffice | when the first office file is added, after the page has asked | yes |
| `/engine/` | zetajs, the office thread | with LibreOffice | yes |
| `/engine/fonts/` | letters that LibreOffice has none of | when a document needs them | yes |

`src/sw.js` keeps one cache for each kind: the app, `/lazy/`, LibreOffice, and the rest of `/engine/`. LibreOffice has its own, so that a change to our part of the converter does not bring the 83 MB again. The build names each cache after a hash of what is in it (`vite.config.ts`). A new version of the app therefore makes a new service worker. It waits until no tab runs the old version, then deletes the caches that older versions of the app left behind. The only other thing the app stores is a mark that the page is being loaded a second time (`src/ui/offline.ts`), and the browser forgets it with the tab.

## The engine

The engine is LibreOffice compiled to WebAssembly. `scripts/fetch-engine.mjs` puts it in `public/engine/`, and git ignores it. Its two large files, 162 and 100 MB, are compressed and cut into pieces of at most 20 MB. `src/engine/client.ts` puts them together again while they arrive. The script writes `public/engine/engine.json` last. The app reads that file before it starts the engine, so a missing or half-finished download gives a message instead of a page that never answers.

It lives in a hidden frame that `src/engine/client.ts` makes for it. LibreOffice stops for good when its memory is full or a part of it is missing, and tells nobody but its own window. The frame gives it a window where every error is known to be its own. When one comes, the file is refused with words, the frame is taken away with its threads and memory, and the next file gets a new one.

It runs in threads that share memory, and browsers allow that only on an isolated page. That takes two headers, from the host or from the service worker ([engineering.md](engineering.md#hosting)).

**Fonts.** The engine itself has letters for Latin, Greek, Cyrillic, Armenian, Georgian, Hebrew, Arabic, Devanagari, Lao and a few smaller scripts. `src/core/letters.ts` reads which characters a document holds and picks the fonts that have the missing ones. LibreOffice looks for fonts only when it starts, so a document that needs other fonts than the one before it gets a new LibreOffice. That takes about a second, because the compiled program is kept. The office thread then names the font for each stretch of text in the open document, because LibreOffice is not good at finding it ([decision 23](decisions.md)). `scripts/fetch-engine.mjs` reads what each font can draw from the font itself and writes it into `engine.json`. The formats from before 2007 are read by LibreOffice first, which stores a copy as OpenDocument for this.

The engine is built for 1 GB. `src/engine/memory.ts` raises that to 2 GB while the file is on its way to the compiler, and stays with 1 GB on a device that will not give more. The file on the server and in the cache is not changed.

## Look

The look is described in [.brand/DESIGN.md](../.brand/DESIGN.md). `src/ui/app.css` takes its colours, sizes and shadows from `.brand/tokens.css`, which is their one home. The font comes after the first paint (`src/ui/font.ts`). Until then Arial stands in, stretched to the same widths, so nothing moves. What the page is held to for contrast, focus, keyboard and reflow is in the [accessibility audit](accessibility-audit.md).
