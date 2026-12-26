# Third-party software

What this project uses, under which licence, and where that was read. All of it was checked on 2026-12-25, and Noto Sans on 2026-12-26.

## In the app that is served

| Software | Version | Licence | Source |
|---|---|---|---|
| [pdf-lib](https://github.com/Hopding/pdf-lib) | 1.17.1 | [MIT](https://github.com/Hopding/pdf-lib/blob/master/LICENSE.md) | npm |
| [pdf.js](https://github.com/mozilla/pdf.js) | 6.5.438 | [Apache-2.0](https://github.com/mozilla/pdf.js/blob/v6.5.438/LICENSE) | npm |
| [qpdf](https://github.com/qpdf/qpdf), built for WebAssembly by [qpdf-wasm](https://github.com/neslinesli93/qpdf-wasm) | 0.3.1 | [Apache-2.0](https://github.com/qpdf/qpdf/blob/main/LICENSE.txt), the wrapper [ISC](https://github.com/neslinesli93/qpdf-wasm/blob/master/LICENSE) | npm |
| [zetajs](https://github.com/allotropia/zetajs) | 1.2.0 | [MIT](https://github.com/allotropia/zetajs/blob/main/LICENSE) | npm, copied to `public/engine/zeta/` |
| [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), cut down to 118 letters | 2023 | [OFL-1.1](https://github.com/schibsted/schibsted-grotesk/blob/main/OFL.txt) | `src/ui/SchibstedGrotesk-s.woff2` |
| [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic), as [packed by Expo](https://github.com/expo/google-fonts) | 2.015, in package 0.4.2 | [OFL-1.1](licences/OFL-1.1.txt), the package MIT | npm |
| LibreOffice, built for WebAssembly by allotropia | 24.2.8.0 | [MPL-2.0](https://www.libreoffice.org/about-us/licenses/) | downloaded to `public/engine/lowa/` |
| 21 [Noto fonts](https://github.com/notofonts), for scripts, symbols and emoji, listed in `scripts/engine-pin.json` | pinned by commit | [OFL-1.1](licences/OFL-1.1.txt), as each font file says itself | downloaded to `public/engine/fonts/`, unchanged |

The qpdf build holds libjpeg-turbo (IJG and BSD-3-Clause) and zlib (Zlib). pdf.js reads scans with OpenJPEG (BSD-2-Clause) and with the JBIG2 reader of PDFium (BSD-3-Clause and Apache-2.0). pdf-lib brings in `@pdf-lib/standard-fonts` and `@pdf-lib/upng` (MIT), `pako` (MIT and Zlib) and `tslib` (0BSD).

## The engine

The engine is not in this repository. `scripts/fetch-engine.mjs` downloads it from allotropia's server, and the app serves it compressed and in pieces, and otherwise unchanged. In the visitor's browser the app raises one number in it, the limit on its memory (`src/engine/memory.ts`).

Whoever serves the app also passes on the engine. MPL-2.0 then asks them to say where its source code is. allotropia [lists the source](https://github.com/allotropia/zetajs#readme) of the files on its server:

- [LibreOffice, branch zeta-24-2](https://git.libreoffice.org/core/+/refs/heads/distro/allotropia/zeta-24-2)
- [Emscripten](https://github.com/allotropia/emscripten/commits/fixed-3.1.65)
- [Qt 5.15.2](https://github.com/allotropia/qt5/tree/5.15.2%2Bwasm) and [its base module](https://github.com/allotropia/qtbase/tree/5.15.2%2Bwasm)

**We treat the engine as a whole as GPL version 3.** [Qt for WebAssembly](https://doc.qt.io/archives/qt-5.15/wasm.html) is offered under that or a commercial licence, and which one allotropia has is not stated on the pages above. MPL-2.0 allows the combination. The code of this app is not part of the engine and stays MIT. This is a reading of the published texts, not legal advice.

The build writes `licences.html` with the licence of every package in it, the texts the engine asks for (`licences/`) and the links above. The app links to that page.

Two things only the publisher can tell: which commits the pinned files were made from, and the full list of libraries and fonts inside. The files hold no such list.

## In development only

| Software | Licence |
|---|---|
| [TypeScript](https://github.com/microsoft/TypeScript), [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 |
| tend, which draws the map: `docs/tend/loop.js` and `docs/tend/loop.css` | MIT |
| [Vite](https://github.com/vitejs/vite), [Vitest](https://github.com/vitest-dev/vitest), [Oxlint](https://github.com/oxc-project/oxc) | MIT |
