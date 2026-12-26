# reDeckr

**Merge PDFs, images and office documents into one PDF, inside the browser tab. No file is uploaded.**

![Six Word, Excel and PowerPoint files on the board as ten pages, ready to export](docs/images/screenshot.png)

You have one PDF to hand over, and its parts are a Word letter, a budget in Excel, a slide deck and a few scans. Add them all to the page, put the pages in order, and export. Your own browser does the work, so the salaries in that budget never reach anyone's server.

- **Add** PDF, JPEG, PNG, Word, Excel, PowerPoint, OpenDocument and RTF files, by the button or by dropping them on the page.
- **Arrange** the pages by dragging, with the buttons on each page, or with the arrow keys. Rotate a page or remove it. The last page you removed can be put back.
- **Export** one PDF. PDF pages are copied as they are, so text stays text. A page you removed leaves nothing behind in the file.
- **Wide spreadsheets** are turned or scaled to fit one page across, and a print area set in Excel is respected.
- **Offline** use works after the first visit.

## Try it

Open **[redeckr.com](https://redeckr.com)**. To run it yourself you need [Node](https://nodejs.org) 26.

```sh
npm ci
npm run engine   # for office files only
npm run dev
```

Open the address it prints. `npm run engine` downloads LibreOffice, built to run in a browser, once. PDFs and images work without it, and an office file then tells you to run it.

## No file leaves the tab

The tests check this on the wire. They run a whole session in a real browser and record everything that leaves it. They fail if a piece of a document is found in what was sent, if anything is uploaded, or if any address but the app's own is contacted. A second test leaks on purpose, to show that the recorder would notice.

**The public site counts visits and use.** It sends a short message to [cfx-analytics](https://github.com/c-f-x/cfx-analytics) when the page is opened, when it has been in sight for 10 seconds, 1 minute and 5 minutes, when files were added, and when a PDF was saved. Each message says which of these it was, the address of the page and the time. The first one also says which site led there. None says how many files there were, their names or their kinds. The counter also learns which browser and which country it came from, as any server does. It tells visitors apart for a day at most, by a code made from their internet address, and does not keep the address with the visit. There are no cookies, and nothing is sent for a browser that asks not to be tracked. `tests/count.spec.ts` fails if a message says anything more. A copy that you build yourself counts nothing.

```sh
npx playwright install chromium firefox webkit
npm run test:browser   # PDFs and images
npm run test:engine    # office files, with the real converter
```

When an office file needs a font that the converter lacks, the page asks its own site for that font. The site can then tell that somebody converted a file with, say, Thai in it. It learns nothing else about the file.

The recorder is [tests/wiretap.ts](tests/wiretap.ts). It does not watch DNS lookups or WebRTC.

## What it costs to load

| | Size, uncompressed | Held by |
|---|---|---|
| The page, ready to use, before its font | under 47 KB | `tests/first-paint.spec.ts` |
| The whole first visit, with all it needs to work offline | under 445 KB | `tests/first-paint.spec.ts` |
| The converter, when the first office file is added | 83 MB, and 262 MB once unpacked | `scripts/engine-pin.json` |
| A font for a script the converter has no letters for, when a file needs it | 30 KB to 11 MB | `scripts/engine-pin.json` |
| A font for answers in a form, when Western European letters are not enough | 629 KB | `package-lock.json` |

The page asks before it downloads the converter, and you can leave the office files out instead (`tests/ask.spec.ts`). It is downloaded once. The browser keeps it, and later files are converted with the network off (`tests/cache.spec.ts`). The fonts are kept too, and the first file that needs one needs the network.

## Known limits

- **Very large office files are refused.** The converter can use 2 GB of memory, or 1 GB on a device that will not give more. What counts is the size of the pictures once unpacked: a deck of 40 phone photos fits, and one of a hundred may not. The page then says so, and goes on working (`tests/oom.spec.ts`).
- **Other scripts get a font of ours.** Chinese, Japanese, Korean, Thai, Khmer, Burmese, Tibetan, Amharic, the scripts of India and emoji are drawn in fonts of the [Noto](https://fonts.google.com/noto) project, whatever font the file names. The letters are right and their style may differ. Rare scripts, such as Cherokee and Mongolian, still come out as empty boxes, and the page does not warn you. PDFs are not affected.
- **Form fields stay behind.** What was typed into a form is kept as text on the page. Most forms bring a drawing of it. When one does not, reDeckr can draw Latin, Greek and Cyrillic letters, and says so when an answer has others. Bookmarks come along, except those that point to a removed page or out of the file. The headings of a Word file become bookmarks too. A digital signature is no longer valid after any merge.
- **The conversion has not been judged by eye.** Tests hold that the text and the pages survive for ten small Word, Excel and PowerPoint documents, and that OpenDocument and RTF files open. The older `.doc`, `.xls` and `.ppt` formats are accepted, and tested only with small files that LibreOffice wrote. Whether the result looks right is for you to check before you send it.
- **Chromium is tested most.** In Firefox and WebKit, which Safari is made of, the tests merge, convert and export (`tests/other-browsers.spec.ts`). Real phones and Safari itself have not been tried.
- **A PDF that asks for a password is refused.** Unlock it first. One that opens without a password is accepted, also when it asks programs not to change it.
- **Pages move whole.** You cannot edit what is on them.

## Put it on a server

`npm run build` writes a static site to `dist/`. Run `npm run engine` before it. It works at the root of a site and in a folder. No file is larger than 20 MB; [docs/engineering.md](docs/engineering.md#hosting) has the details.

## How it is made

[pdf-lib](https://github.com/Hopding/pdf-lib) writes the PDF, [pdf.js](https://github.com/mozilla/pdf.js) draws the thumbnails, and [LibreOffice](https://www.libreoffice.org) converts office files through [zetajs](https://github.com/allotropia/zetajs). The typeface is [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk). Their licences are in [THIRD-PARTY.md](THIRD-PARTY.md).

- [Architecture](docs/architecture.md): the parts, and what is downloaded when
- [Engineering](docs/engineering.md): the rules, and the test that holds each one
- [Decisions](docs/decisions.md): what was chosen, and why
- [The look](.brand/DESIGN.md): colours, type and how the app talks
- [Contributing](CONTRIBUTING.md) and [reporting a security fault](SECURITY.md)

## Support

[!["Buy Me A Coffee"](https://www.buymeacoffee.com/assets/img/custom_images/orange_img.png)](https://buymeacoffee.com/jahala)

## License

[MIT](LICENSE). The office converter is a separate program that this repository does not hold. Whoever serves it passes it on under the GPL, version 3; [THIRD-PARTY.md](THIRD-PARTY.md) says why.
