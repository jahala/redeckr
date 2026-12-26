# Engineering

How code is written, tested and shipped here. The test commands and their times are in [AGENTS.md](../AGENTS.md#test-strategy).

## Rules, and what holds them

| Rule | Held by |
|---|---|
| No byte of a person's file leaves the browser | `tests/privacy.spec.ts`; `tests/privacy-office.spec.ts` for the engine. DNS and WebRTC are not watched. |
| The public site tells of a visit, the time the page was in sight, files added and a PDF saved, and nothing about the files; a browser that asks not to be tracked sends none; other builds hold no counting code | `tests/count.spec.ts` |
| The recorder in those tests hears a leak | `tests/privacy.spec.ts`, which leaks on purpose in eight ways |
| After one visit the app works offline; after one conversion, so does converting | `tests/offline.spec.ts`, `tests/cache.spec.ts` |
| The page paints for under 47 KB without waiting for its font, and a first visit is under 445 KB | `tests/first-paint.spec.ts` |
| Nothing asks for the engine until an office file is added | `tests/first-paint.spec.ts`, `tests/lazy.spec.ts` |
| A missing or half-installed engine gives a message that says what to do | `tests/provisioning.spec.ts` |
| A document that is too large gives a message, and the next one converts | `tests/oom.spec.ts` |
| A LibreOffice that gets stuck while it starts is replaced by a new one | `tests/oom.spec.ts` |
| LibreOffice does not hear that its window has another size, for which the page would wait | `tests/oom.spec.ts` |
| When the converter fails, the browser's console says why, and the page says what to do | `tests/interrupted-download.spec.ts` |
| The page asks before it downloads the converter, once, and fetches none of it when the answer is no | `tests/ask.spec.ts` |
| A converter download that breaks at any file gives a message, and can be tried again | `tests/interrupted-download.spec.ts` |
| Only the pinned engine and fonts are installed | `tests/fetch-engine.spec.ts` |
| Text in scripts the engine lacks looks as Chromium draws it in the same font, also beside emoji and other scripts | `tests/letters-office.spec.ts`; which font for which text, `tests/letters.spec.ts` |
| A PNG goes into the PDF as it is packed, no pixel changes, and every kind looks as it did | `tests/png.spec.ts`, `tests/matches-screen.spec.ts` |
| A font is fetched only for a file that needs it, and once | `tests/cache.spec.ts` |
| A new version replaces the old caches, and brings LibreOffice again only when that changed | `tests/update.spec.ts`, `tests/cache.spec.ts` |
| Every part is connected to the page | `tests/app.spec.ts` |
| Contrast, focus order, keyboard use, reflow, reduced motion | `tests/a11y.spec.ts` |
| A removed page leaves nothing of itself in the file | `tests/removed-pages.spec.ts` |
| What was typed into a form shows on the page, also when the file leaves the drawing to the reader, in Latin, Greek and Cyrillic letters | `tests/forms.spec.ts`; when the font for it is fetched, `tests/form-letters.spec.ts` |
| A PDF that is written a little wrong, and that readers open, keeps all its pages | `tests/odd-files.spec.ts` |
| Links lead to the same pages as before, however the file says which, and those to removed pages lead nowhere | `tests/links.spec.ts`, `tests/removed-pages.spec.ts` |
| Bookmarks lead to the same pages as before, in the order of the pages, and those of removed pages are gone | `tests/bookmarks.spec.ts` |
| The headings of a Word file become bookmarks, and slides and sheets bring none that the converter made up | `tests/import-docx.spec.ts`, `tests/import-pptx.spec.ts` |
| The exported file looks like the board it came from | `tests/matches-screen.spec.ts`, `tests/layers.spec.ts`, `tests/forms.spec.ts` |
| A PDF that opens without a password is accepted, protected or not | `tests/restricted.spec.ts` |
| Files added while others are read wait their turn, and the export waits for all of them | `tests/unsaved-work.spec.ts` |
| A removed page can be put back, a page can be moved without dragging, and each tile shows its page number | `tests/board.spec.ts` |
| The app works in a folder, without the two headers, and leaves the caches of other sites alone | `tests/pages.spec.ts`, `tests/pages-office.spec.ts` |
| Firefox and WebKit merge, convert and export | `tests/other-browsers.spec.ts`, in CI on Linux for Firefox and on a Mac for WebKit |
| The build holds the licence of every part, and the page links to them | `tests/licences.spec.ts` |
| A page can be shown large from its corner, as large as the window allows, and dragging it still moves it | `tests/look.spec.ts` |
| Leaving with pages that were not exported asks first | `tests/unsaved-work.spec.ts` |
| A refused file gives a reason and leaves the rest alone | `tests/errors.spec.ts` |
| Each state of the page says in words what is going on | `tests/states.spec.ts` |
| A scanned page has its picture, whatever format the scanner wrote, also offline and in a browser that is a year or two old | `tests/scans.spec.ts` |
| A picture fills the space it gets, turned or not | `tests/thumbs.spec.ts`, `tests/matches-screen.spec.ts` |
| A page is drawn with as many dots as the screen shows it with, so thin lines and small text stay | `tests/previews.spec.ts` |
| The app has one name, reDeckr | `tests/repo.spec.ts`, `tests/licences.spec.ts` |
| The page looks as the owner approved it (`.brand/`) | nothing yet; compared by eye |
| `src/core/` does not import the page or the engine | `tests/repo.spec.ts` |
| The public site gets the two headers that the converter needs | `tests/repo.spec.ts` |
| A browser that cannot run the converter is told so before the download | `tests/no-webgl.spec.ts` |
| Docs name only paths that exist, and AGENTS.md stays under 150 lines | `tests/repo.spec.ts` |
| No path from anyone's own computer, no engine file and no key is committed | `tests/repo.spec.ts` |
| Types are right in the app, the tests, the scripts and the workers; no promise is left unawaited | `npm run check`; `tests/repo.spec.ts` for a script hidden from it |
| No mocks, stubs, TODOs, fallbacks or compatibility shims | nothing yet; read for it in review |
| Every behaviour starts as a failing test | nothing yet; read for it in review |

## Tests

There are three tiers, listed in `vitest.config.ts`. A new test file is in the quick tier unless it is named there.

- **quick** calls the core directly, in Node.
- **browser** builds the app as `npm run build` does, serves it, and drives it in Chromium. The server has no engine, whether or not one is installed.
- **engine** does the same with the real engine. It stops at once if the engine is not installed.

LibreOffice needs WebGL inside a worker, and stops without it. In CI on Linux, Firefox gets it from a virtual screen (`xvfb-run`). WebKit for Linux does not have it, so `.github/workflows/safari.yml` tests WebKit on a Mac, for every pull request that touches the app or the engine.

A build for a test stays in memory, and each run takes a free port, so runs do not meet and leave no files. `tests/fetch-engine.spec.ts` writes to a temporary folder and removes it. Nothing checks that.

The quick and browser tiers run whole. They are short enough that choosing tests by what changed would save little and could miss one.

Wait for something the app says, such as its phase on `document.body`, and never for a length of time. After writing a test, break the code it covers and see it fail.

The documents in `tests/corpus/` are written by `scripts/make-corpus.mjs`. Change the script, then run it. The page counts in it were measured in Microsoft Word with `scripts/word-page-count.applescript`, which needs a Mac with Word.

## What this project does without

These are usual foundations that a static page with no accounts, no money and no server data has no use for.

- **State kept per request or per user:** there is no server, and one tab is one person.
- **Recorded steps for changing stored data:** the only thing stored is a cache, and a new version replaces it (`src/sw.js`).
- **One door for calls that cost money:** the app makes none.
- **An alarm when background work fails:** there is no background work.
- **A release command with a dry run:** a push to `master` is the release. It goes out only after every test has passed, and pushing the commit before it takes it back.
- **A proof that the privacy tests still catch a leak, run on its own:** `tests/privacy.spec.ts` leaks on purpose in every run.

## Moving to another engine

1. Put the new files' sizes and SHA-256 hashes, and a new version, in `scripts/engine-pin.json`.
2. Move `public/engine/lowa/` to the trash. Run `npm run engine`, then `npm run test:engine`. The memory limit is raised by looking for how the engine asks for memory (`src/engine/memory.ts`); a build that asks another way fails there.
3. Run `node scripts/fidelity-render.mjs` and compare the pictures in `docs/findings/fidelity/` with the [rubric](fidelity-rubric.md).
4. Check [THIRD-PARTY.md](../THIRD-PARTY.md) against the new build.

To add a font, put its address at a fixed version, its size and its hash under `fonts` in `scripts/engine-pin.json`, and run `npm run engine`. Everything else follows from what the font can draw. A font for one script goes before those for many, because the first that has a letter gets it.

## Hosting

The public site is https://redeckr.com, on Cloudflare's static hosting. It is files only, with no code that runs there. [Requests for them are free and unlimited](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), so more visitors cost nothing. Keep it that way: a script in front of the files (`main` in `wrangler.jsonc`) would count, and so would a storage service.

- The deploy job in `.github/workflows/ci.yml` builds and sends it. Its key may change every Worker in the account, the narrowest right Cloudflare has for this. So only a push to `master` gets it, in a job of its own that runs no code but Cloudflare's tool.
- To take a version back, revert the commit and push. Faster, in Cloudflare: Workers, `redeckr`, Deployments, Rollback.
- redeckr.com, the redirect from www.redeckr.com and "Always Use HTTPS" are set in Cloudflare and not in this repository.

Another host must:

- answer 404 for a file that does not exist;
- take files of 20 MB. Cloudflare stops at 25 MiB for one file ([limits](https://developers.cloudflare.com/workers/platform/limits/)), so `scripts/fetch-engine.mjs` cuts the two large files of the engine into pieces;
- serve `licences.html` with the rest. It holds the notices that must go along ([THIRD-PARTY.md](../THIRD-PARTY.md)).

Install the engine before `npm run build`. The build copies it into `dist/`. The addresses in it are relative, so it works at the root of a site and in a folder.

**Counting visits.** A build counts visits and use when `VITE_COUNT` is set to `https://<token>@<host>`, the public token and the address of a [cfx-analytics](https://github.com/c-f-x/cfx-analytics) project. The deploy job in `.github/workflows/ci.yml` takes it from a variable of the repository, so a fork counts nothing. The job stops when the variable is not set.

It is best to send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` with every file. The converter needs them. `public/_headers` has them for Cloudflare. Where the host cannot, as on GitHub Pages, the service worker adds them. The first visit then loads twice, and only while nobody has begun (`src/ui/offline.ts`). An office file added before that is refused, with what to do about it.

## The README's picture

`node scripts/screenshot.mjs` takes it from the running app. Run it when the page changes.
