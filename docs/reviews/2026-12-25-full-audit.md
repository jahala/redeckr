# Full audit, 2026-12-25

**Since then.** Findings 1 to 7, 9, 10, 12, 14, 15 and 16 are fixed, each with a test. Two are fixed in part: of 11, links and bookmarks work, and fillable fields do not; of 13, the page asks before the download and shows how far it has come, and cannot cancel it. 8 is fixed since 2026-12-26 for the scripts it names, and rare ones are still boxes. For 17, the licences are in place and the publisher has not been asked. 18 is fixed too: PNG pictures are no longer unpacked (`src/core/png.ts`). The changes for GitHub Pages are made, and tested on a server that behaves like it. The rest of this page is as it was written.

**Verdict.** The app does the ordinary job well and keeps its privacy promise: no document tried here made it send anything. It is not ready for strangers, because it can export something other than what it shows, keep a removed page inside the file, and freeze for good with the person's work locked in.

Audited: commit 5923241, built as `npm run build` does. Driven in Chromium, and more briefly in Firefox 162 and WebKit 27.2, on a laptop with 48 GB of memory. **CONFIRMED** means it was made to happen. **PLAUSIBLE** says what is missing.

| State of the repository | |
|---|---|
| Fresh clone, README commands in order | all work, the engine download included |
| Tests | 81 pass (40 quick, 25 browser, 16 engine); none is skipped; none of them sees the findings below |
| Types, lint, `npm audit`, workflow syntax | clean |
| CI | has never run |

## Findings, most harmful first

### 1. A deck with many large pictures freezes the page, and the finished pages are locked in. CONFIRMED

**What happens.** "Converting…" stays for ever. Add and Export are both off, so pages that were already arranged cannot be exported. Only a reload helps, and that loses them.

**How.** Add a PDF, then a deck with 24 different 12-megapixel photos, one per slide.

| Deck | File | Result |
|---|---|---|
| 22 slides, 12 megapixels each (268 in all) | about 73 MB | converts, 14 s |
| 24 slides, 12 megapixels each (293) | 80 MB | freezes |
| 14 slides, 24 megapixels each (336) | 81 MB | freezes |
| 120 slides, 2 megapixels each (230) | 129 MB | converts, 16 s |
| 26 slides of flat colour, 12 megapixels each (317) | **5 MB** | freezes |

The limit is the number of pixels, about 270 to 290 million, and the file's size says little. The README's "37 MB" and "the message was unreadable" describe it wrongly: there is no message.

**Cause.** The engine has exactly 1 GB. When it runs out, it stops inside a worker and writes to the console. `src/engine/client.ts:104-122` and `:154` wait for an answer that never comes.

**Smallest honest fix, in two steps. Both were tried on a copy.**

1. Set `helper.Module.onAbort` before `helper.start()`. The engine then reports the stop to the page, after 11 s in the trial. Reject every waiting job with words a person can use. A second engine in the same tab hung in the trial, so later office files must be refused at once with "export what you have, then reload".
2. Give the engine 2 GB. The limit is written in `soffice.wasm` as one memory import, at byte 15381: `03 808001 808001`. Changed to `03 808002 808002`, and with `Module.INITIAL_MEMORY = 2147483648`, the 24-slide deck converted in 15 s and a 40-slide deck of 133 MB in 27 s. Step 1 is still needed. Not known: whether phones and small computers grant 2 GB. The installer would make this change after checking the hash, and `THIRD-PARTY.md` would have to say that the engine is changed.

**Test.** The 5 MB deck in the last row is cheap to generate. Expect a refusal that names the file, and then a working export.

### 2. A removed page can still be inside the exported file. CONFIRMED

**What happens.** Someone removes the page with the salaries and sends the PDF. The page is not visible, but its whole content is in the file for anyone who looks.

**How.** Make a PDF where page 1 links to page 3. Add it, remove page 3, export, and run `qpdf --qdf`. The text of page 3 is there. The same happened with a Word file whose first page links to its second: after one reference was changed in the export, the removed page opened and could be read. A table of contents makes such links, so this is common.

**Cause.** `src/core/export.ts:64`. pdf-lib copies all that a page refers to, and a link refers to its target page.

**Fix.** Before copying, empty the pages that are not wanted. This made the test below pass and broke no other quick test:

```ts
const wanted = new Set(indices)
for (const [index, page] of document.getPages().entries()) {
  if (!wanted.has(index)) document.context.assign(page.ref, PDFNull)
}
```

**Test** (it fails today with "expected 2 to be 1"):

```ts
const pageObjects = (pdf: PDFDocument) => pdf.context.enumerateIndirectObjects()
  .filter(([, v]) => v instanceof PDFDict && v.get(PDFName.of('Type')) === PDFName.of('Page')).length

const source = await PDFDocument.load(await makePdf([[300, 400], [310, 410]]))
const [first, second] = source.getPages()
first!.node.set(PDFName.of('Annots'), source.context.obj([
  { Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [second!.ref, 'Fit'] },
]))
const all = addSource(emptyAssembly(), await loadOrThrow(await source.save(), 'linked.pdf'))
const exported = await PDFDocument.load(await exportPdf({ ...all, pages: deletePage(all.pages, 1) }))
expect(pageObjects(exported)).toBe(exported.getPageCount())
```

### 3. Export is offered while a file is still being converted, and that file is missing without a word. CONFIRMED

**What happens.** A Word file is converting. The person drops a PDF as well. When the PDF is in, the page says "3 pages · 1 file", hides its busy sign and turns Export on. The export has 3 pages. The Word file's pages turn up later, at the end.

**Cause.** `src/ui/main.ts:100-131`. Two runs of `addFiles` share one `loadingLabel`, and the first to finish clears it. The Add button is off while files are read, but dropping is not.

**Fix.** One queue for all added files; loading ends when the queue is empty. This also keeps the order in which files were given.

**Test.** Hold the request for `/engine/engine.json` open, add an office file, drop a PDF, wait for its page, and expect `#export` to be disabled. It fails today without the engine installed.

### 4. A phone photo is shown upright and exported lying on its side. CONFIRMED

**How.** Add a JPEG with EXIF orientation 6, which is how phones store most upright photos. The thumbnail is upright. The exported page is 4032 by 3024 points, unrotated.

**Cause.** `src/core/export.ts:71`. The browser obeys the orientation mark and pdf-lib ignores it.

**Fix.** Read the mark when the image is loaded, and turn or mirror the page in the export. There are eight values.

**Test.** Put an EXIF block with orientation 6 into `tests/fixtures/photo.jpg` (320 by 200) and expect a page seen as 200 by 320.

### 5. A layer that was switched off is switched on by the export. CONFIRMED

**What happens.** A drawing or form with a hidden layer, such as internal notes, looks clean on the board. In the exported file the notes are visible in Poppler, the PDF renderer that `pdftoppm` uses. Rarer than the findings above, but it discloses what someone hid.

**Cause.** `src/core/export.ts:59-65`. The list of which layers are off is in the document's catalog (`/OCProperties`), and only pages are copied.

**Fix.** Carry the layer settings of the copied pages into the output's catalog.

**Test.** Export a page with one layer in `/OFF`, and expect that layer in `/OFF` of the export.

### 6. A broken download or a full disk freezes the page in the same way. CONFIRMED

**How.** Cut the connection half way through each engine file:

| File cut | Result |
|---|---|
| `soffice.js`, `soffice.wasm`, `soffice.data.js.metadata`, `office-thread.js` | hangs, Export off |
| `soffice.data` | "the conversion engine failed to start"; a second try works |
| `zetaHelper.js` | the message shows a web address; a second try works |

The result is the same with and without the service worker. It also hangs when the browser allows the site only 60 MB, as private windows and full disks may do: `src/sw.js:170` waits for the cache to accept the file, and fails the download when it does not.

**Cause.** `src/engine/client.ts:104-122`. Starting ends only on "ready", or on a page error whose text contains "soffice". That test catches one file out of six.

**Fix.** Fetch every engine file from the app first, reading each to its end, and start the engine only when all are there. Any failure is then one caught error with one message. The same loop can count bytes, which finding 13 needs. In `src/sw.js`, answer with the file even when it cannot be kept.

**Test.** For each file in the table, cut the response half way and expect a refusal that mentions the connection. Then restore it and expect the next try to work.

### 7. Closing the tab or removing a page by mistake loses work without a question. CONFIRMED

**How.** Add files, rotate a page, reload: the board is empty and nothing asked. The ✕ on a page acts at once and has no undo. The only way back is to add the file again and sort it into place.

**Cause.** There is no `beforeunload` handler anywhere, and `src/ui/main.ts:203` keeps no earlier list.

**Fix.** Ask before leaving when there is work that has not been exported. The page list is already an immutable value, so undo is keeping the previous one.

**Test.** Add, rotate, reload, and expect a dialog. It fails today.

### 8. Chinese, Japanese, Korean, Thai and emoji become empty boxes, and nobody is told. CONFIRMED

**How.** Convert a Word file with these scripts. Each character prints as a box. The text is still in the PDF underneath, so a test that reads text passes. Arabic, Greek, Cyrillic and Hindi were drawn.

**Cause.** The engine carries 136 font files, and none covers these.

**Fix.** Say so in the README now. A check of the document's characters before conversion could warn on the page. Adding a font is a larger choice, because each is several megabytes.

**Test.** Convert a file with one such character and expect a warning that names it.

### 9. A hundred scanned pages take 3 to 5 GB of memory, and keep it. CONFIRMED

| 100 pages of A4 | File | Time until all thumbnails | Tab's memory | With the fix |
|---|---|---|---|---|
| 200 dpi | 71 MB | 1.1 s | 2,976 MB | 1,093 MB, 3.8 s |
| 300 dpi | 218 MB | 2.0 s | 5,364 MB | 1,402 MB, 6.2 s |

Export took about 1 s. On this laptop nothing failed. That a phone or an 8 GB computer closes the tab is PLAUSIBLE; it was not tried on one.

**Cause.** `src/ui/thumbs.ts:36-50` draws every page at once, and pdf.js keeps each decoded scan.

**Fix.** Draw one page at a time and call `page.cleanup()` after each. The last column is that change, measured on a copy.

**Test.** Count pages being drawn at the same moment, and expect a small fixed number.

### 10. Several refusals say something untrue. CONFIRMED

| File | What the page says | What is true |
|---|---|---|
| PDF that opens freely but restricts editing, as some bank statements do | "is password-protected, unlock it" | the person never needed a password |
| The same, saved for fast web viewing | "appears to be damaged" | it is encrypted |
| iPhone photo (HEIC), WebP, GIF, TIFF | "is not a PDF, image, or office document" | it is an image of a kind the app cannot read |
| Word file with a password | the same | it is a Word file; remove the password first |

**Cause.** `src/core/load.ts:38-48` looks for `/Encrypt` only in the last 4,096 bytes, and a PDF saved for the web has it near the start. `:140-143` has one sentence for everything else.

**Fix.** Search the whole file. Recognise the four image kinds and the locked office container by their first bytes, and name them. The last two rows were tried with files that hold only the right first bytes.

**Test.** One small file per row, each with its own expected reason.

### 11. Links inside a document, bookmarks and form fields are lost. CONFIRMED

**What happens.** The README says "PDF pages are copied as they are". After an export, a contents page's links lead nowhere, bookmarks are gone, and a form can no longer be filled in. Values already typed were still visible in two viewers. Acrobat was not available to try.

**Cause.** These live in the document's catalog, or point at pages, and `src/core/export.ts:59-81` copies pages only.

**Fix.** Correct the README first. Then point links at the exported copy of their page, which belongs with the fix for finding 2. Bookmarks and fields are features to decide on.

**Test.** Export a document with a link from page 1 to page 2, and expect the target to be a page in the file.

### 12. A photo becomes a page 1.4 metres wide. CONFIRMED

**What happens.** One pixel becomes one point, so a 12-megapixel photo is a page of 56 by 42 inches next to A4 letters of 8 by 12. A reader sees page sizes jump. This is written down as intended (`docs/architecture.md`), so changing it is the owner's choice.

**Fix.** Place a photo on a page no larger than A4, keeping all its pixels.

**Test.** A 4032 by 3024 photo gives a page whose long side is at most 842 points.

### 13. The first office file starts a very large download that the page calls "Converting". CONFIRMED

**What happens.** The first office file fetches 262 MB, or about 83 MB compressed. The page shows a spinner with no size, no progress and no way to stop. On a slow line it looks broken, and on a phone it costs money. A screen reader says "Reading 1 file…" and then nothing.

**Cause.** `src/ui/main.ts:114-119`. The comment says that this step needs saying out loud, but the text never reaches `say()`.

**Fix.** "Fetching the converter, 20 of 83 MB, once only", shown and spoken, with a way to cancel.

**Test.** Hold an engine file open and expect the live region to mention the converter.

### 14. The board hides what tells pages apart. CONFIRMED

- At 1280 pixels wide, most labels lose their page number: "memo.docx · …" twice, "scans100-20…" a hundred times. The whole label is only in a tooltip, which touch screens do not have (`src/ui/app.css:280`).
- The number badge covers the first word at the top left of the page, where most titles start (`src/ui/app.css:289`).
- A rotated page is drawn too large for its frame, so its edges are cut off. An upright page turned once loses its heading from view (`src/ui/main.ts:163`).

**Fix.** Put the page number in an element of its own that never shrinks, and shorten only the file name. Move the badge off the picture. Fit the picture to the frame after turning it.

**Test.** Rotate a page and expect the picture's box to lie inside its frame. Measure that the page number is not cut.

### 15. Keyboard users lose their place, and there is no way to move a page with single taps. CONFIRMED

- After an export started from the keyboard, focus is on the page body, and the next Tab starts from the top. Closing the error message does the same. `src/ui/main.ts:85`, `:268`.
- Pages move by dragging or by arrow keys only. WCAG 2.2 AA, which `docs/accessibility-audit.md` claims, asks for a way without dragging for people who point (2.5.7).
- A tile is a plain list item to a screen reader. That Space may not reach it in the reading mode of NVDA or VoiceOver is PLAUSIBLE; it needs a trial with each.

**Fix.** Return focus to Export, and to Add files after closing the message. Add "move earlier" and "move later" buttons on the page in focus.

**Test.** Export with Enter and expect `#export` to have focus.

### 16. The first screen does not say what makes this app worth trusting. CONFIRMED by looking

In five seconds a visitor sees a product name, an 11-pixel line of code-style text, a pale button and an empty page. The strongest reason to stay, that files are never uploaded, is the smallest text there. Nothing is marked as the first step: the only coloured button is Export, and it is off. On a phone the page says "Drop files", which a phone cannot do.

**Fix, for the owner to see first.** On the empty board: one line on what it does, one on privacy in body size, and Add files as the coloured button. The board with pages on it is calm and clear, and can stay.

### 17. The licence papers are not in place. CONFIRMED

- There is no LICENSE file. `README.md`, `CONTRIBUTING.md`, `AGENTS.md` and `docs/decisions.md` say that no licence is chosen; the owner has since chosen MIT.
- The built file with pdf-lib holds no copyright or licence text. MIT asks for both in every copy.
- What serving the engine asks for is under [Licences](#licences).

**Fix.** Add LICENSE and the `license` field in `package.json`, correct the four files, and have the build write one notices file that the page links to.

**Test.** Expect the build to hold a notice for every package in it.

### 18. A 60 MB PNG freezes the page for 13 seconds during export. CONFIRMED

A PNG of 6000 by 8000 pixels froze the page 1.5 s when added and 12.7 s on export, so the busy sign stood still. Normal screenshots are far smaller. **Cause.** `src/core/export.ts:54` decodes and packs again on the page's own thread. **Fix.** Move the export to a worker, if large PNGs turn out to matter.

## GitHub Pages

**Yes, the whole app can run at `https://<account>.github.io/pdf-unifier/`, office files included.** The present build cannot: under a sub-path its script gives 404, and without the two headers an office file hangs.

### Evidence

- **A patched copy worked** on a local server with a sub-path, no headers and real 404s. Word, Excel, PowerPoint and PDF files converted and exported in Chromium, Firefox and WebKit. With the server switched off, a second visit still converted a new file.
- **The same engine is already served by Pages.** Another project, `https://erseco.github.io/document-converter/`, serves `soffice.wasm` and `soffice.data` with exactly the sizes pinned here.
- **Pages does compress both.** Read from that site today, with `Accept-Encoding: gzip`:

| File | Plain | Sent |
|---|---|---|
| `soffice.wasm` | 161,667,499 | 54,367,038 |
| `soffice.data` | 99,520,604 | 28,839,085 |
| `soffice.js` | 858,124 | 159,890 |
| `soffice.data.js.metadata` | 215,180 | 28,329 |

### What a visitor downloads

| | Plain | Compressed |
|---|---|---|
| First visit | about 0.5 MB | 0.2 MB |
| First thumbnail of a PDF page | 1.7 MB | 0.5 MB |
| First office file | 262 MB | **83.4 MB** |

100 GB a month is about **1,190 new people who add an office file**, or about 145,000 who use only PDFs. Later visits use the kept copy, unless the browser has cleared it. The 100 GB is a [soft limit](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). The same page says that Pages is not meant for running a business.

### The first visit

The service worker can add the headers, but only to a page it already controls. So the first visit needs one reload.

- **That reload does cost files** if any are on the board: 3 pages before, 0 after.
- **It can be made safe.** The copy reloaded itself once, and only while the board was empty. It was ready 0.25 s after opening on a fast line, and 5 s after with 0.6 s added to every request.
- **Someone quicker than that keeps their pages.** PDFs and images need no headers. An office file must then get a message such as "export, then reload", and never an automatic reload.
- **A forced refresh (Shift and reload) bypasses the worker.** The page is then without headers until the next normal reload, so the app must check `crossOriginIsolated` before it starts the engine.

### What must change

| Where | Change |
|---|---|
| `vite.config.ts` | set `base` to the sub-path |
| `src/engine/client.ts:16` | build the address from `import.meta.env.BASE_URL` |
| `src/engine/client.ts:89` | refuse with words when the page is not isolated; today it hangs |
| `public/engine/office-thread.js:12` | import `./zeta/zetaHelper.js` |
| `src/ui/offline.ts:14` | register under the base address; add the one safe reload |
| `src/sw.js:45-46`, `:118`, `:123`, `:127`, `:188` | work from the worker's own address |
| `src/sw.js:194-204` | add the two headers to every answer |
| `src/sw.js:155` | delete only caches whose names start with `pdf-unifier-` |
| `scripts/fidelity-convert.html`, `scripts/static-server.mjs`, `tests/` | the same addresses, and a server mode that behaves like Pages |

The `src/sw.js:155` line matters to others. All Pages sites of one account share one origin, and today this worker deletes every cache it does not know. CONFIRMED: a cache named `other-project-v1` was gone after the first visit.

Publish through a workflow that uploads the built site. A branch cannot hold it, because GitHub [blocks files over 100 MiB](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github). Keep the engine in the workflow's cache: the publisher has one address, "latest", and if that changes, neither a new clone nor a deployment can install the pinned engine.

The service worker also asks for five addresses that do not exist on each first visit, because `src/sw.js:52` takes text in scripts for addresses. It does no harm beyond noise.

## Licences

This is a reading of the published texts, not legal advice.

**What was read**

- [Qt's page for WebAssembly](https://doc.qt.io/archives/qt-5.15/wasm.html) offers a commercial licence or GPL version 3. It does not mention LGPL.
- The source the publisher links to agrees: [`qwasmintegration.cpp`](https://github.com/allotropia/qtbase/blob/5.15.2%2Bwasm/src/plugins/platforms/wasm/qwasmintegration.cpp) is under a commercial licence or GPL 3 or later. The pinned `soffice.wasm` contains that part by name (`QWasmIntegrationPlugin`).
- LibreOffice is under MPL 2.0, which allows a combination with GPL code (section 3.3).

**So, if we serve the engine,** treat the engine as a whole as GPL 3. Our own code can stay MIT. We must:

1. Give every recipient the texts of GPL 3 and MPL 2.0, on the site.
2. Say, next to the engine and on a page the app links to, what it is, that it has no warranty, and whether we changed it.
3. Say there where its source is. GPL 3 section 6(d) allows another server, but we stay responsible for the source being there. The links are in [THIRD-PARTY.md](../../THIRD-PARTY.md). Keep our own copy of the source that matches the pinned build.
4. Name the fonts. The files include Liberation, DejaVu, Noto, Carlito, Caladea, Linux Libertine, Amiri and others, mostly under the Open Font License.

**Still unknown:** whether the publisher holds a commercial Qt licence, and if that would cover us; which exact commits the pinned build was made from, since the links go to moving branches; and the complete list of libraries inside. No licence text or credits file was found among the engine's 1,903 packed files. One question to the publisher could settle all three.

## Ready for strangers?

Compared with a well-kept public repository, these are missing:

- **LICENSE**, as in finding 17.
- **A clean history.** The first commit still holds a spreadsheet with telephone numbers that could belong to real people. Publish from one new commit.
- **A link to try it.** A visitor must install Node 26 to see anything.
- **Private vulnerability reports** switched on in GitHub's settings. `SECURITY.md` sends people there, and the button does not exist until then.
- **A first green CI run**, a tagged release, issue and pull request templates, and a code of conduct.

The README also needs these corrections: the memory limit (finding 1), "copied as they are" (finding 11), the missing scripts (finding 8), and "only Chromium is tested". The app did work in Firefox and WebKit: PDF, photo, Word, Excel, dragging, rotating and export.

## Good, and to be protected

- **The privacy promise held.** Word, OpenDocument, RTF and spreadsheet files that point at outside pictures, sections and web services were converted while everything leaving the browser was recorded. Nothing went out. The tests watch the wire and leak on purpose to prove that they would notice.
- **One list of pages.** Screen, state and export share one immutable list. That makes most of these fixes small.
- **The core is pure.** Failures are values, and the converter is passed in. Every test proposed for findings 2 to 5 fits the existing helpers.
- **The engine is pinned by hash**, and the installer refuses anything else.
- **Loading in stages.** The page is ready for under 40 KB, and nobody pays for the converter without needing it.
- **Offline use** works, for conversion too.
- **Speech, focus and contrast** were thought about from the start; finding 15 is what is left.
- **The documents** say plainly what does not work.

## Refuted

- **Exporting twice, or double-clicking Export, makes two files.** A double click makes one.
- **The same file twice confuses the pages.** Each is a source of its own.
- **Removing every page breaks the page.** It returns to its first state, with focus on Add files.
- **Pages already rotated, cropped or of odd sizes export wrongly.** All came out as shown, up to 14,400 points wide.
- **CMYK, transparent, 16-bit and progressive images fail.** All were added and exported.
- **A 108-megapixel JPEG fails.** It was added and exported in under a second.
- **Forty phone photos are too heavy.** They took half a second and about 1.1 GB.
- **Adding files while a page is held by the keyboard mixes the order.** It does not.
- **Dark mode is broken.** There is none. The page stays light and readable, so nobody is hurt.
- **Pages may not compress such large files.** It does; see the table.

## Not checked

Real phones, Safari itself, Acrobat, NVDA and VoiceOver; a computer with little memory; older `.doc`, `.xls` and `.ppt` files; the owner's own 37 MB deck; a real deployment to Pages; and whether converted documents look right by eye.
