# Decisions

Each entry says what was chosen and why. The newest is last. Entries 1 to 5 come from the first version and were made by the agents that built it.

## 1. Everything happens in the browser (2026-07-02)

The files people most need to combine are contracts, budgets and signed papers. A server would mean handing them over first, so there is none.

## 2. pdf-lib writes the PDF, pdf.js draws the thumbnails (2026-07-02)

pdf-lib copies pages between documents without drawing them again. pdf.js draws pages well and cannot write them. Both run in the browser.

## 3. Pages move whole (2026-07-02)

The app does not change what is on a page: no annotation, no redaction, no text editing.

## 4. LibreOffice converts office files (2026-08-17)

Two engines were tried in the browser. OnlyOffice's x2t reads every format but cannot produce a PDF without the whole editor ([the trial](findings/x2t-wasm.md)). LibreOffice, driven through zetajs, converts all three families. The price is its size.

## 5. The app chooses the paper for a wide sheet (2026-08-17)

A spreadsheet that nobody has printed asks for upright paper, and the engine then cuts wide tables into several pages. The app measures what will be printed and turns or scales the page first. A print area the author set is respected ([the measurements](findings/wide-sheets.md)).

## 6. pdf.js stays on version 4 (2026-12-25)

Later versions decode the image formats of scanned pages (JPEG 2000 and JBIG2) with separate files that the app would have to serve and cache. Without them a scanned page has no thumbnail. The move needs that work and a scanned test document. Decision 26 made the move.

## 7. The engine is pinned by hash (2026-12-25)

The publisher has one address for the engine, called "latest", and no address for a version. `scripts/engine-pin.json` holds the SHA-256 of each file, and the installer refuses anything else. If the publisher replaces the files, installing stops with a message until the pin is moved or the files are kept somewhere of our own.

## 8. The build versions the caches (2026-12-25)

The first version cached the engine for good under a fixed name, so a returning visitor would never have received a new one, and old app files stayed for ever. The names now come from what was built.

## 9. The licence is MIT (2026-12-25)

The owner chose it. It covers the code in this repository. The converter keeps its own licences, and whoever serves the app has to pass those on. The build does that by writing `licences.html`, which the page links to.

## 10. Export copies pages with its own code (2026-12-25)

pdf-lib copies whatever a page points at: the pages its links lead to, and every field of a form. A removed page stayed in the file that way, unseen and readable. `src/core/copy-pages.ts` empties the unwanted pages first. Links between kept pages work, also those that give their page a name or a number, as the contents pages of LaTeX do: the copy says the page itself, for the list of names stays behind. Form fields that can still be filled in, and signatures, do not survive a merge. Bookmarks did not either, until decision 25.

## 11. An image page is never larger than A4 (2026-12-25)

One pixel to one point is right for a small picture and makes a phone photo wider than a door. The pixels are kept, so nothing is lost when the page is enlarged.

## 12. qpdf opens protected PDFs (2026-12-25)

Many PDFs from banks and public offices open for anyone and ask programs not to change them. pdf-lib cannot read them. Its maintained fork, `@cantoo/pdf-lib` 2.11.1, failed on every sample under strict parsing and would have broken the 500 KB limit for a first visit. qpdf reads them all, and is fetched only when one arrives. The exported file does not carry the request on. A PDF that asks for a password is still refused.

## 13. LibreOffice runs in a frame that can be thrown away (2026-12-25)

It cannot be started twice in one window, and it does not recover from running out of memory. The page used to wait for it for ever, with Export switched off. Checking a file's size beforehand was considered and left out: a deck of 5 MB can need more memory than one of 129 MB, so any limit would refuse files that work.

## 14. The converter may use 2 GB (2026-12-25)

About 25 phone photos in one deck filled the 1 GB it is built for. The limit is one number in `soffice.wasm`, and nothing else depends on it. It is changed in the browser, so the file we serve still has the hash its publisher gave it. More than 2 GB would need another build.

## 15. Undo, buttons to move a page, clearer labels and a new first screen (2026-12-25)

The owner tried the four in the working app beside the old version, and answered "ok" to each. One removed page can be put back, the last one, until another is removed. The buttons that move a page are always in sight, because some people do not find what only shows under the pointer. The first screen opens with the promise that files stay on the device.

## 16. The service worker adds the headers that GitHub Pages cannot send (2026-12-25)

The converter needs two headers, and Pages has no setting for them. The worker puts them on every answer. It can only do so for a page opened after it, so the first visit is loaded twice. That never happens once somebody has begun to choose or drag a file, because a reload empties the board. All sites of one account on Pages share one address, so the worker deletes only caches that carry its own name.

## 17. The app is called Decker (2026-12-25)

It was pdf-unifier until the owner rejected that name and chose Decker, which they had used for it earlier. Nobody used the app yet, so the old name has no redirect and no cache is carried over. The exported file is `merged.pdf`: people send it on, so it does not carry our name. Another product, at deckerai.app, also calls itself Decker.

## 18. A new look, and what it costs (2026-12-25)

The owner chose it from a mockup of every screen. It is written down in [.brand/DESIGN.md](../.brand/DESIGN.md). Three things follow from it.

- **The limit for a first visit is 440 KB, and was 500.** The font is 28 KB. It got its room, and more, when the build stopped sending 90 KB of measurements for 13 fonts that pdf-lib can write with and the app never does (`onlyHelvetica` in `vite.config.ts`). The limit is a round number of our own, just above what the app weighs. The page itself still has to paint in under 40 KB, so the code that reads and writes PDFs now comes with the first file, and the font after the first paint.
- **After an export the page says "Saved as one PDF with 12 pages" and not where it is.** A browser does not tell a page where a download went, or whether somebody cancelled it.
- **A picture is at most twice as high as it is wide.** A long till receipt would otherwise stretch its whole row.

## 19. The public site counts visits, without cookies (2026-12-25)

The owner wants to know how many people use it. "Nothing leaves the tab" was therefore no longer true, and the promise is now the narrower one that matters: no file does. The site sends one message for a visit to the owner's own counter, cfx-analytics. The counter is a setting of the build and not a line in the code, so the tests, a local run and somebody else's copy hold no counting code at all. Which files people add is not counted, not even their number. Since decision 25 more than the visit is counted, and still nothing about files.

## 20. The app is called reDeckr (2026-12-25)

This replaces decision 17. The owner registered redeckr.com and took the name from it, because another product already uses Decker. In text it has a capital D, so that people read "re-deck". Addresses, code and file names are `redeckr`. Nobody used the app yet, so the old name has no redirect here either.

## 21. The public site is on Cloudflare, as files only (2026-12-25)

The owner chose it over GitHub Pages, "as long as we keep it dirt cheap". GitHub Pages has a soft limit of 100 GB a month and cannot send the two headers of decision 16. Cloudflare's static hosting has no limit on requests, costs nothing and sends the headers, so the first visit no longer loads twice. The service worker still adds them, for anyone who puts a copy on a host that cannot.

Cloudflare takes files of up to 25 MiB, and the converter has one of 162 MB. A storage service would have done, and has a price above a certain use. So the two large files are compressed and cut into pieces instead, and the app puts them together. The download fell from 262 to 83 MB. Compression by the host would make it about 52, and only on a host that does it.

We serve the converter ourselves. Its publisher has a public address for it, with no fixed version and no promise that it stays, and whoever serves it could see who converts files and change what runs beside them.

## 22. The first screen says what the app does, and a page can be shown large (2026-12-25)

The owner found that the first screen of decision 15 promised that files stay on the device and never said what the app is for: "we havent at all explained what redeckr does". So the headline now says it, three small pictures under it show it, and the promise stands beside the button, where somebody decides to add a file. They tried all of it in the working app, on 2026-12-25, and said "looks good, lets go live".

- **The pictures are drawn with the papers of the pile.** Photos of the screen would weigh more than the whole page. The drawings and the words with them took the page from 39 to 43 KB, so the limit of decision 18 is now 45 and was 40. It is a number of our own, and saying what the app does is worth the difference. The large view's own code and styles come with the first page that is opened.
- **The sign that shows a page large is always in sight, in the page's corner.** With a mouse the page itself opens too. A finger on a page may be about to scroll or drag, so on a phone only the sign opens: the owner did not want it to get in the way of dragging.
- **The large view only shows.** Turning and removing stay on the board, where the result can be seen among the other pages.
- **The footer is the same on both screens.** It says that the app is free and open source and that visits are counted, and it has a way to report a problem.

## 23. Fonts are fetched for the documents that need them (2026-12-26)

The owner asked to look at other languages. Office files in Thai, Chinese, Japanese, Korean, Khmer, Burmese, Tibetan, Amharic and most scripts of India came out as empty boxes, and so did most emoji. Warning people was the smaller choice. The letters could be drawn, so they are.

- **Fonts come one by one.** All 21 weigh 37 MB, on top of the converter's 83. Most files need none and nearly all others need one. The price is that our own site can tell from the request that somebody has a file in that script, which the README says.
- **LibreOffice gets exactly the fonts of one document.** It is started again when the next one needs others. So a file comes out the same whatever was added before it.
- **We name the font for each stretch of text.** LibreOffice looks for a font by itself when a letter is missing. That lost vowel signs in 47 of 120 Khmer words and 93 of 120 Burmese ones, dropped words beside an emoji, and printed three scripts in a row on top of each other. With the fonts named, every tested word has the same ink as in Chromium. The document is changed only in memory.
- **Chinese characters take the shapes of the language around them.** Kana means Japanese and hangul means Korean. Otherwise the language that the file names decides, and without one they are the simplified Chinese ones.
- **Emoji are in colour**, because a flag has no shape without it.
- **One weight for each font.** Bold and slanted text is made from the regular one. A second weight would double the download.

## 24. PNG pictures are not unpacked (2026-12-26)

The audit found that a large PNG froze the page for 13 seconds at export. pdf-lib unpacks each picture to its pixels and packs it again. A PDF can hold the rows of a PNG as they are, so now they go in untouched. The audit had suggested a worker. That would have kept the same work and only moved it.

Measured in Chromium on one laptop, with pictures of 6000 by 8000 pixels, before and after:

| PNG | Longest freeze | Export | PDF |
|---|---|---|---|
| 42 MB, no transparency | 6.4 s, now 0.2 s | 6.8 s, now 0.9 s | 136 MB, now 42 MB |
| 53 MB, transparent | 6.0 s, now 0.3 s | 7.2 s, now 9.3 s | 135 MB, now 34 MB |
| 53 MB, could be transparent and is not | 5.1 s, now 0.3 s | 7.7 s, now 10.5 s | 135 MB, now 34 MB |

- **Transparency costs time.** A PDF wants it as a picture of its own, so the rows are split and both halves are packed again. That takes somewhat longer than before, because the browser gets its turn every 30 ms.
- **pdf-lib still reads the rare kinds**: interlaced pictures, those with transparency by colour, and those that stop half way.

## 25. Use is counted, bookmarks stay, and the big download asks first (2026-12-26)

The owner wanted to know how long people stay and whether they use the app, without cookies. For that and three other open choices they asked for a second look, which was done [with Jev](research/2026-12-26-jev-four-choices.md). They said "go" to all four, tried them in the working app, and said "looks good, continue".

- **Four things are counted**: visits, time on the page, files added and PDFs saved. The time is told in three steps, at 10 seconds, 1 minute and 5 minutes, because a phone often gives a page no chance to say that it is being closed. Time behind another tab does not count. Files are told as "some were added", with no number, name or kind. The footer names all four.
- **The page asks before it downloads the converter.** 83 MB can cost money on a phone. A Cancel button would only have helped after it had begun. The other files are added whatever the answer, and a file that was left out is not shown as an error. After a yes the page does not ask again.
- **Bookmarks that the files came with are kept.** One that points to a removed page goes, title and all, since the title can say what was on the page. They follow the order of the pages. When the pages of a file were not moved, its own order stays. There is no bookmark for each file, because it would show file names to whoever gets the PDF.
- **LibreOffice makes no bookmarks.** It would add "Slide 1", "Slide 2" and the name of every sheet, which nobody put there. The headings of a Word file were lost with them, until decision 28.
- **The picture for shared links says what the app does** in the large line, and that files stay on the device in the small one. The owner then asked for a clearer promise than "Your files stay on this device." It is now "Your files are not uploaded. They stay private, on this device.", there and beside the button.
- **The page may weigh 47 KB, and was 45. A first visit may weigh 445 KB, and was 440.** The question and the bookmarks need the room.

## 26. pdf.js moves to version 6 (2026-12-26)

This replaces decision 6. A scan of 100 pages (A4, 300 dpi, 124 MB) took 23 seconds to show all its pages in Chrome, and now takes less than 4. Version 4 did not use Chrome's own decoder for JPEG, because of faults in Chrome that have been repaired since. Its slow one had to do each picture. The tests had not shown this: Playwright's small Chromium does not count as Chrome for pdf.js, and always was quick.

- **It also corrects a wrong picture.** A photo that a camera had marked as turned was shown turned when it came inside a PDF. The exported file was right.
- **The app hands pdf.js the two programs that read scans**, for JPEG 2000 and for JBIG2 and fax. They are 325 KB, come when the first such scan is shown, and are kept for offline use.
- **We take the build called "legacy".** The standard one calls functions that browsers got only months ago. Without them no page has a picture.
- **Making the pictures of photos smaller was tried and dropped.** In the small Chromium it saved 480 MB for 40 photos. In real Chrome it saved about 50 and had a higher peak.
- **Memory stays about the same.** With that scan on the board, Chrome's tab holds 370 MB and was 450, and its graphics process holds 510 and was 270.

## 27. A LibreOffice that gets stuck is started again (2026-12-26)

About one start in a thousand stops inside LibreOffice, a second after its threads begin, without an error. We saw it once in 1040 fresh starts on a laptop, and it had stopped two test runs before. The page then said "Converting…" for ever. The program comes to us compiled, and its threads could not be looked into while they stood still, so the cause is not known.

The page now gives it 30 seconds from the moment that it has all it needs. A start takes about four. Then the page removes it and starts a new one, with 60 seconds, and a last one with 120. More time each round is for devices that are only slow. The three numbers are a guess, and no slow phone has been measured. The tests cause the fault by hand: it did not come back by itself in the 664 starts after the change.

## 28. The headings of a Word file become bookmarks (2026-12-26)

The owner agreed, as long as only the way to move around in the file changes and not the pages. Every pixel of the four Word files in `tests/corpus/` is the same with and without them, and the file still opens with the list of bookmarks closed. It holds for every text document that LibreOffice opens. Slides and sheets still get none.

The owner also decided that forms stay as they are: what was typed is kept on the page, and nobody can fill in the rest after a merge.

## 29. Answers in forms are drawn in more letters (2026-12-26)

Some forms store an answer without a drawing of it. pdf-lib draws it in Helvetica, which has the letters of Western Europe only. A Polish or Greek answer stopped the export with a message.

- **Such an answer is now drawn in Noto Sans.** It is 629 KB, comes when an answer needs it, and is kept for offline use. Only the letters that were used go into the PDF, which adds about 30 KB.
- **pdf-lib asks for a program of 700 KB to do this**, called fontkit. It can lay out every script there is. `src/form-letters/truetype.ts` does it for the scripts that need no laying out: Latin, Greek and Cyrillic.
- **Answers in Chinese, Arabic, Thai and other scripts are still refused**, unless the form brings a drawing. The message names the field and says what to do.
- **The limit for a first visit stays at 445 KB.** This was 416 bytes too much. The build now leaves out the lists of two sign fonts in pdf-lib that the app never writes with.

## 30. LibreOffice does not hear that its window has another size (2026-12-26)

In WebKit, which Safari is made of, the whole page stood still in about one of 120 starts of LibreOffice. Decision 27 does not help there, because a page that stands still cannot run its clock either.

We caught it four times in 472 starts, and each time in the same place. zetajs sends the event "resize" on every start, so that the picture on the screen fits. The call stack shows one wait inside another, which we read like this. LibreOffice has the page send a note to one of its threads. When the mailbox is in use, the page waits, and does what LibreOffice's threads ask of it meanwhile. That can need the same mailbox, and then the page waits for itself. Nobody sees that picture here, so LibreOffice no longer gets the event.

- **This closes the most common way into the freeze, and not every way.** In 668 starts after the change the page never stood still there. Once it waited for more than three seconds in another place, while it did something that LibreOffice had asked of it (`checkMailbox` in soffice.js). The test tool broke that wait off, so whether it would have ended is not known.
- **The ten documents in `tests/corpus/` come out the same**, every pixel of their 18 pages.
- **The freeze could not be caused on purpose.** Being late with the event, sending it 2000 times a second and changing the size did not do it. So the test holds that the event stays away.
- **Whether this is also why LibreOffice gets stuck in Chrome is not known.** The page went on there, so it may be something else.
