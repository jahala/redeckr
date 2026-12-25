window.tendMap = {
  "schema": "tend-export/4",
  "map": "docs/tend",
  "pages": [
    {
      "id": "assemble-core",
      "kind": "loop",
      "title": "One file out, nothing leaves the tab",
      "dek": "Load PDFs and images, merge them into one document, reorder, rotate and delete pages, then export a single clean PDF, entirely inside the browser tab.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "This is the spine of reDeckr: every other loop feeds pages into it, and it has to feel instant and lossless, because it handles exactly the documents people are least willing to upload.",
          "blocks": []
        },
        {
          "heading": "The Sunday-night board pack",
          "text": "Runa has five files and a Monday deadline: a budget spreadsheet from finance, a deck from marketing, two signed PDFs, and a memo in Word. Every tool that promises to \"merge documents into one PDF\" wants them uploaded first — and the salaries in that budget file mean she can't. The moment of greatest need is exactly the moment she is least allowed to be careless — that pain has its own page, [the upload tax](the-upload-tax.tend.html).\n\nassemble-core is the answer at the center of this app: a surface where pages from any source pile up, get shuffled into order, and leave as one file — while the network tab stays silent the whole time.",
          "blocks": []
        },
        {
          "heading": "How it works",
          "text": "<svg viewBox=\"0 0 660 300\" role=\"img\" aria-label=\"Pages from three source documents flow into one export-ordered PDF\" xmlns=\"http://www.w3.org/2000/svg\">\n  <style>\n    .doc { fill: var(--surface); stroke: var(--border-strong); stroke-width: 1; }\n    .t   { font-family: var(--mono); font-size: 10px; fill: var(--text-muted); }\n    .pg  { font-family: var(--mono); font-size: 10px; fill: var(--text-2); }\n    .row { fill: var(--bg-2); stroke: var(--border); stroke-width: 1; }\n    .flow { fill: none; stroke-width: 1.4; opacity: .5; }\n  </style>\n  <!-- source: memo.docx -->\n  <rect class=\"doc\" x=\"10\" y=\"14\" width=\"132\" height=\"72\" rx=\"6\"/>\n  <text class=\"t\" x=\"22\" y=\"32\">memo.docx</text>\n  <rect class=\"row\" x=\"22\" y=\"40\" width=\"108\" height=\"16\" rx=\"3\"/><text class=\"pg\" x=\"30\" y=\"52\">page 1</text>\n  <rect class=\"row\" x=\"22\" y=\"60\" width=\"108\" height=\"16\" rx=\"3\"/><text class=\"pg\" x=\"30\" y=\"72\">page 2</text>\n  <!-- source: budget.xlsx -->\n  <rect class=\"doc\" x=\"10\" y=\"112\" width=\"132\" height=\"72\" rx=\"6\"/>\n  <text class=\"t\" x=\"22\" y=\"130\">budget.xlsx</text>\n  <rect class=\"row\" x=\"22\" y=\"138\" width=\"108\" height=\"16\" rx=\"3\"/><text class=\"pg\" x=\"30\" y=\"150\">sheet 1</text>\n  <rect class=\"row\" x=\"22\" y=\"158\" width=\"108\" height=\"16\" rx=\"3\"/><text class=\"pg\" x=\"30\" y=\"170\">sheet 2</text>\n  <!-- source: deck.pdf -->\n  <rect class=\"doc\" x=\"10\" y=\"210\" width=\"132\" height=\"72\" rx=\"6\"/>\n  <text class=\"t\" x=\"22\" y=\"228\">deck.pdf</text>\n  <rect class=\"row\" x=\"22\" y=\"236\" width=\"108\" height=\"16\" rx=\"3\"/><text class=\"pg\" x=\"30\" y=\"248\">slide 1</text>\n  <rect class=\"row\" x=\"22\" y=\"256\" width=\"108\" height=\"16\" rx=\"3\"/><text class=\"pg\" x=\"30\" y=\"268\">slide 2</text>\n  <!-- target: board-pack.pdf -->\n  <rect class=\"doc\" x=\"472\" y=\"14\" width=\"176\" height=\"268\" rx=\"6\" style=\"stroke: var(--accent)\"/>\n  <text class=\"t\" x=\"484\" y=\"34\" style=\"fill: var(--accent)\">board-pack.pdf</text>\n  <rect class=\"row\" x=\"484\" y=\"44\"  width=\"152\" height=\"22\" rx=\"3\"/><text class=\"pg\" x=\"494\" y=\"58\">1 · memo — page 1</text>\n  <rect class=\"row\" x=\"484\" y=\"72\"  width=\"152\" height=\"22\" rx=\"3\"/><text class=\"pg\" x=\"494\" y=\"86\">2 · deck — slide 1</text>\n  <rect class=\"row\" x=\"484\" y=\"100\" width=\"152\" height=\"22\" rx=\"3\"/><text class=\"pg\" x=\"494\" y=\"114\">3 · deck — slide 2</text>\n  <rect class=\"row\" x=\"484\" y=\"128\" width=\"152\" height=\"22\" rx=\"3\"/><text class=\"pg\" x=\"494\" y=\"142\">4 · budget — sheet 1</text>\n  <rect class=\"row\" x=\"484\" y=\"156\" width=\"152\" height=\"22\" rx=\"3\"/><text class=\"pg\" x=\"494\" y=\"170\">5 · budget — sheet 2</text>\n  <rect class=\"row\" x=\"484\" y=\"184\" width=\"152\" height=\"22\" rx=\"3\"/><text class=\"pg\" x=\"494\" y=\"198\">6 · memo — page 2</text>\n  <!-- flows: memo p1 → row 1, memo p2 → row 6 -->\n  <path class=\"flow\" style=\"stroke: var(--m-code)\"  d=\"M 130 48  C 300 48,  330 55,  484 55\"/>\n  <path class=\"flow\" style=\"stroke: var(--m-code)\"  d=\"M 130 68  C 320 68,  330 195, 484 195\"/>\n  <!-- budget s1 → row 4, s2 → row 5 -->\n  <path class=\"flow\" style=\"stroke: var(--ok)\"      d=\"M 130 146 C 310 146, 330 139, 484 139\"/>\n  <path class=\"flow\" style=\"stroke: var(--ok)\"      d=\"M 130 166 C 310 166, 330 167, 484 167\"/>\n  <!-- deck s1 → row 2, s2 → row 3 -->\n  <path class=\"flow\" style=\"stroke: var(--accent)\"  d=\"M 130 244 C 320 244, 330 83,  484 83\"/>\n  <path class=\"flow\" style=\"stroke: var(--accent)\"  d=\"M 130 264 C 330 264, 340 111, 484 111\"/>\n</svg>\n^caption: pages from three sources, one export order — the visible order IS the file order.\n\nThree moving parts, all inside the tab:\n\n1. **Reading.** pdf.js parses every loaded PDF and paints one thumbnail per page. Images (JPEG, PNG) become single-page entries in the same stream.\n2. **Assembling.** pdf-lib copies pages *losslessly* — the exported file carries the original page objects, not re-rendered approximations. A scan is not compressed again.\n3. **Ordering.** There is exactly one ordering: the visible thumbnail sequence. Export walks that array and nothing else — no second source of truth to drift.",
          "blocks": []
        },
        {
          "heading": "Trade-offs",
          "text": "- **Client-only sets a memory ceiling.** Everything lives in tab memory: a merge of 200 pages is tested, and nothing larger is. The app does not warn before it reaches the ceiling.\n- **Lossless copy means no content editing.** Pages move whole; the text inside them is never touched. Editing page content is a recorded scope-out, not a gap (see Tried).\n- **A PDF with a password is refused.** The message names the file and says why. The app does not ask for the password.",
          "blocks": []
        },
        {
          "heading": "Edge cases",
          "text": "- Mixed page sizes are preserved, never normalized — an A5 insert stays A5 in the pack.\n- Rotation metadata is honored on import, and adjustable per page before export.\n- A corrupt file is rejected with a readable error that names the file; the session survives it.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "merging a 3-page and a 2-page PDF yields exactly 5 pages in the chosen order",
          "method": "code",
          "who": null,
          "evidence": "tests/assemble.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "266fed05bfc65d",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "reorder [1,2,3] → [3,1,2] exports pages in exactly that sequence",
          "method": "code",
          "who": null,
          "evidence": "tests/reorder.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "ee5f6506d3f513",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "a JPEG and a PNG each become one correctly-sized PDF page",
          "method": "code",
          "who": null,
          "evidence": "tests/images.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "4f50072fdb88c8",
          "principal": "cli"
        },
        {
          "id": "c4",
          "claim": "exporting a 200-page merge completes under 3 seconds on a mid-range laptop",
          "method": "code",
          "who": null,
          "evidence": "tests/perf.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "d476591cb7ce61",
          "principal": "cli"
        },
        {
          "id": "c5",
          "claim": "a corrupted input is rejected with a readable error and the session survives",
          "method": "code",
          "who": null,
          "evidence": "tests/errors.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "38a1f88e06873a",
          "principal": "cli"
        },
        {
          "id": "c6",
          "claim": "thumbnails visually match the exported pages on the 12-file sample set, at least 11 of 12",
          "method": "agent",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        },
        {
          "id": "c7",
          "claim": "drag-reorder feels instant and certain — no ghost jumps, no doubt about where a page will land",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        }
      ],
      "needs": [],
      "children": [],
      "for": [
        "the-assembler"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-07-02 chose **pdf-lib** for assembly + **pdf.js** for thumbnails — both fully client-side; a server path was never on the table (privacy is the product)",
        "2026-07-02 scope-out: **no editing of page content** in this loop — annotation and redaction are a separate bet, not scope creep here"
      ],
      "releases": null,
      "release": null,
      "state": "open",
      "proof": {
        "from": [
          "assemble-core"
        ],
        "pass": 5,
        "claimed": 0,
        "fail": 0,
        "human": 1,
        "open": 1
      },
      "capture": null
    },
    {
      "id": "convert-engine",
      "kind": "loop",
      "title": "Office files become PDFs inside the tab",
      "dek": "Convert docx, xlsx and pptx to PDF entirely client-side, with the engine fetched only when the first office file is dropped.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "The core app stays small. The engine arrives on demand and is cached, so the second visit works offline.",
          "blocks": []
        },
        {
          "heading": "The claim that fell",
          "text": "This loop began life as \"impossible\": the first plan recorded *no good in-browser converter exists* and shipped pptx as permanently deferred. A landscape re-check overturned that within a day — which is the system working as designed. A deferred check is a claim like any other, and claims get re-verified.\n\nTwo real engines exist:\n\n- **LibreOffice-WASM (zetajs).** The full LibreOffice engine compiled to WebAssembly. The zetajs wrapper is MIT, the builds are upstream open source and self-hostable, and a working in-browser convert-to-PDF demo already exists. Full fidelity across all three formats — it *is* LibreOffice. The cost: 262 MB on disk, downloaded once. Chromium, Firefox and WebKit are tested.\n- **OnlyOffice x2t-WASM.** CryptPad has shipped it in production for years, precisely so documents never leave the user's browser. AGPL-3.0 and considerably smaller. It does not output PDF directly, so it was rejected ([the finding](../findings/x2t-wasm.md)).",
          "blocks": []
        },
        {
          "heading": "The lazy-load contract",
          "text": "The engine must never tax someone who only merges PDFs. Three promises, each a test below: the first paint of the app stays small; the engine is fetched only when an office file actually arrives; and once fetched, it is cached — conversion works with the network off.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "the app converts all ten corpus files, Word, Excel and PowerPoint, to PDF in the browser",
          "method": "code",
          "who": null,
          "evidence": "tests/convert.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "02d6bb9d70fcc6",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "first paint of the app ships under 500 KB — no engine bytes until an office file arrives",
          "method": "code",
          "who": null,
          "evidence": "tests/first-paint.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "09bfa0782de597",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "second visit converts with the network disabled — the engine is cached",
          "method": "code",
          "who": null,
          "evidence": "tests/cache.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "8545f869122ec4",
          "principal": "cli"
        },
        {
          "id": "c4",
          "claim": "fidelity: converted output preserves layout on at least 8 of the 10-file corpus, judged against the rubric",
          "method": "agent",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        },
        {
          "id": "c5",
          "claim": "license posture (MPL-2.0 engine, AGPL-3.0 alternative) reviewed and approved for how this ships",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        },
        {
          "id": "c6",
          "claim": "a fresh clone's first office-file drop either self-provisions the engine or fails with a message naming `node scripts/fetch-engine.mjs` — never a raw module path (the first thing a new person meets)",
          "method": "code",
          "who": null,
          "evidence": "tests/provisioning.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "1b8f37d105e89c",
          "principal": "cli"
        },
        {
          "id": "c7",
          "claim": "an office file that needs more memory than the converter has is refused in words, and the next file still converts; a deck of photos that needs more than 1 GB converts",
          "method": "code",
          "who": null,
          "evidence": "tests/oom.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "a2fc91cbb5c538",
          "principal": "cli"
        },
        {
          "id": "c8",
          "claim": "the corpus carries a real-world tier — multi-MB, photo-heavy — so the ceiling is exercised by the verifier forever (the toy-fixture lesson)",
          "method": "code",
          "who": null,
          "evidence": "tests/corpus-real.spec.ts",
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        },
        {
          "id": "c9",
          "claim": "a connection that breaks while the engine is being downloaded gives a message, and the next file can try again",
          "method": "code",
          "who": null,
          "evidence": "tests/interrupted-download.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "e218820645decf",
          "principal": "cli"
        }
      ],
      "needs": [],
      "children": [],
      "for": [
        "the-assembler"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-12-25 found: when the download of `soffice.wasm` breaks, the page says \"loading\" for ever. The engine reports it only as an unhandled \"Failed to fetch\". Not fixed yet",
        "2026-12-25 the x2t check was closed by a rejection: x2t-wasm does not output PDF. The finding is in `docs/findings/x2t-wasm.md`. Its probe left the repository, so the check left this page with it",
        "2026-12-25 the zetajs trial grew into the app, so its check now runs the app itself on the same files",
        "2026-08-18 findings 14 and 15 become RED checks (the owner's real files: provisioning failed with a raw path; a normal 37MB pptx OOM'd the 1GB wasm arena — the-upload-tax's July risk line under-called it). Engine-strategy order: growth build / re-open x2t with the OOM evidence / streaming conversion, then the honest error — the error alone is a bandage",
        "2026-08-17 fleet attempt died twice mid-engine-work (worker process death, not timeout, no test output) — its REAL progress is preserved at `quarantine/convert-engine` (deace497): nine fabricated corpus fixtures (docx/pptx/xlsx), the zetajs scaffold (spike/zetajs/convert.check.mjs + page.html), scripts/fetch-engine.mjs and scripts/static-server.mjs. Next attempt: start from that tree (cherry-pick or recreate), make the engine fetch cached/resumable — the deaths cluster around the large wasm download — and remember the x2t check is decision-shaped: an honest rejection with the finding recorded here is a legitimate close",
        "2026-07-02 **overturned \"pptx is impossible in-browser\"** — found LibreOffice-WASM (zetajs: MIT wrapper, live convert-to-PDF demo, self-hostable) and OnlyOffice x2t-WASM (CryptPad production, AGPL-3.0)",
        "2026-07-02 demoted the light tier (mammoth / SheetJS print pipelines) to fallback — considered only if both engines fail the spike",
        "2026-12-25 fixed: a broken download is refused in words, whichever file it hits, and the next file tries again. The app fetches the engine's large files itself, and LibreOffice runs in a frame that is thrown away when it stops (docs/decisions.md 13)",
        "2026-12-25 the check on large documents no longer asks for a size limit beforehand: a 5 MB deck can need more memory than one of 129 MB, so any limit refuses files that work. The engine now gets 2 GB (docs/decisions.md 13 and 14)"
      ],
      "releases": null,
      "release": null,
      "state": "open",
      "proof": {
        "from": [
          "convert-engine"
        ],
        "pass": 6,
        "claimed": 0,
        "fail": 0,
        "human": 1,
        "open": 2
      },
      "capture": null
    },
    {
      "id": "redeckr",
      "kind": "loop",
      "title": "Many documents in, one PDF out, nothing leaves your browser",
      "dek": "A person with a deadline turns a folder of Word, Excel, PowerPoint, PDF and image files into one polished PDF, entirely on their own machine.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "No upload, no account, no server: open a page, drop the files, arrange the pages, export. The privacy is the product.\n\nThe web is full of tools that merge documents. Every one of them is an upload: to combine the files you must first hand them to someone else's server — and the files people most need to combine are contracts, budgets, signatures, records. That standing pain is written up as [the upload tax](the-upload-tax.tend.html), and the person who feels it weekly is [Runa, the assembler](the-assembler.tend.html).\n\nreDeckr closes it with a browser tab that does everything locally: assembly and page-handling first, office-to-PDF conversion through a lazily-loaded client-side engine second.",
          "blocks": []
        },
        {
          "heading": "The shape of the build",
          "text": "The forest below is ordered by usefulness, not by architecture:\n\n1. **[assemble-core](assemble-core.tend.html)** ships value alone — merge PDFs and images, reorder, export. Someone can love the app before conversion exists.\n2. **[convert-engine](convert-engine.tend.html)** brings office files in — the heavy engine, fetched only when first needed.\n3. The three **import loops** own what is particular to each format.\n4. **[organizer-ui](organizer-ui.tend.html)** is the one surface all of it lives on.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "a first-time user assembles a three-source pack (pdf + docx + xlsx) into one PDF in under five minutes, unaided",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        },
        {
          "id": "c2",
          "claim": "fully offline after first load — assembling and exporting with the network disabled succeeds",
          "method": "code",
          "who": null,
          "evidence": "tests/offline.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "3f77d887ce476c",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "zero upload: a network trace across a full session shows no request carrying file bytes",
          "method": "code",
          "who": null,
          "evidence": "tests/privacy.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "ffc088dc2fd36a",
          "principal": "cli"
        },
        {
          "id": "c4",
          "claim": "every screen passes the accessibility sweep — contrast, focus order, keyboard reach — on the audit checklist",
          "method": "agent",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        }
      ],
      "needs": [],
      "children": [
        "assemble-core",
        "convert-engine",
        "import-docx",
        "import-xlsx",
        "import-pptx",
        "organizer-ui"
      ],
      "for": [
        "the-assembler",
        "the-upload-tax"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-08-17 fleet attempt REFUSED at the audit door, work likely good: the integration build (offline + privacy suites, 42 tests green, genuine verifier stamps from the mandated self-run) sits on `quarantine/pdf-unifier` (71404d7) — the conductor's tamper rule couldn't yet distinguish the verifier's own stamps from a forger's pen (contract v1.1.5 fixed this: self-integral audits). Next attempt: start from that quarantined tree — the work passed its smoke before the refusal; re-prove, don't rebuild",
        "2026-07-02 scope: **local-browser only, forever** — adding a server would rebuild the exact trust problem this exists to remove",
        "2026-07-02 honest zero: nothing is built yet; every box on every page is open — this map is the plan, and it can't pretend otherwise"
      ],
      "releases": null,
      "release": null,
      "state": "open",
      "proof": {
        "from": [
          "redeckr"
        ],
        "pass": 2,
        "claimed": 0,
        "fail": 0,
        "human": 1,
        "open": 1
      },
      "capture": null
    },
    {
      "id": "import-docx",
      "kind": "loop",
      "title": "A Word file becomes pages in the stream",
      "dek": "Drop a .docx and watch its pages appear in the thumbnail stream like any PDF's.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "This loop owns only what is particular to Word. The conversion itself lives in [convert-engine](convert-engine.tend.html).\n\nWord documents are the most common piece of any pack — the memo, the cover letter, the summary. They are also where fidelity anxiety starts: fonts, tables, headers. The fidelity bar here is honest and human-judged: *faithful enough to send*.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "the corpus memo.docx converts and lands as pages in the stream",
          "method": "code",
          "who": null,
          "evidence": "tests/import-docx.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "56d1fef724750a",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "page-count sanity: corpus files land within ±1 page of their desktop-printed count",
          "method": "code",
          "who": null,
          "evidence": "tests/import-docx.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "a0c2d03724750a",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "fidelity: the converted memo is faithful enough to send — fonts, tables, margins hold",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        }
      ],
      "needs": [
        "convert-engine"
      ],
      "children": [],
      "for": [
        "the-assembler"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-07-02 thin by design: format quirks only; anything engine-shaped belongs in #convert-engine"
      ],
      "releases": null,
      "release": null,
      "state": "needs-you",
      "proof": {
        "from": [
          "import-docx"
        ],
        "pass": 2,
        "claimed": 0,
        "fail": 0,
        "human": 1,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "import-pptx",
      "kind": "loop",
      "title": "Slides become pages, one to one",
      "dek": "Drop a .pptx and get one page per slide, dimensions preserved.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "The first plan wrote this off as impossible in a browser. [convert-engine](convert-engine.tend.html) showed that it is possible.\n\nDecks are the layout-heaviest format in any pack: full-bleed images, custom fonts, precise positioning. Fidelity here is the hardest test the engine will face — which is exactly why it's a named human check and not an assumption.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "the corpus deck.pptx converts one slide per page",
          "method": "code",
          "who": null,
          "evidence": "tests/import-pptx.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "d37254b6eba2a8",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "slide dimensions are preserved — a 16:9 deck stays 16:9",
          "method": "code",
          "who": null,
          "evidence": "tests/import-pptx.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "77920316eba2a8",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "fidelity: fonts render and images sit where the author put them",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        }
      ],
      "needs": [
        "convert-engine"
      ],
      "children": [],
      "for": [
        "the-assembler"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-07-02 reopened: this was the \"impossible\" loop — the claim fell when the engine landscape was actually checked"
      ],
      "releases": null,
      "release": null,
      "state": "needs-you",
      "proof": {
        "from": [
          "import-pptx"
        ],
        "pass": 2,
        "claimed": 0,
        "fail": 0,
        "human": 1,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "import-xlsx",
      "kind": "loop",
      "title": "A spreadsheet becomes readable pages",
      "dek": "Drop an .xlsx and get pages a board member can actually read — print areas respected, wide sheets turned landscape instead of clipped.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "Spreadsheets are the most privacy-sensitive piece of a typical pack (budgets, salaries), which makes the local-only guarantee matter most here.\n\nThe conversion lives in [convert-engine](convert-engine.tend.html); this loop owns the spreadsheet-specific judgment calls — what a sheet *should look like* as paper.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "the corpus budget.xlsx converts with its declared print area respected",
          "method": "code",
          "who": null,
          "evidence": "tests/import-xlsx.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "632f73d0cb1f36",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "a sheet wider than A4 portrait lands landscape, not clipped",
          "method": "code",
          "who": null,
          "evidence": "tests/import-xlsx.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "c7548dc0cb1f36",
          "principal": "cli"
        },
        {
          "id": "c3",
          "claim": "fidelity: numbers, gridlines and header rows read cleanly at print size",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        }
      ],
      "needs": [
        "convert-engine"
      ],
      "children": [],
      "for": [
        "the-assembler"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-07-02 thin by design: sheet-to-paper judgment only; the engine lives in #convert-engine"
      ],
      "releases": null,
      "release": null,
      "state": "needs-you",
      "proof": {
        "from": [
          "import-xlsx"
        ],
        "pass": 2,
        "claimed": 0,
        "fail": 0,
        "human": 1,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "organizer-ui",
      "kind": "loop",
      "title": "Arranging pages should feel like moving paper",
      "dek": "The one surface everything lives on: a stream of page thumbnails from every loaded document, drag to reorder across sources, rotate or delete per page, one export button.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "The bar is physical intuition — direct, certain, no surprises about where a page will land.\n\nThis loop consumes [assemble-core](assemble-core.tend.html)'s engine and adds only interaction. It carries the app's whole feel: if this surface hesitates, the product reads as untrustworthy no matter how correct the export is.",
          "blocks": []
        }
      ],
      "shape": {
        "text": "The declared structure — what the agent check below judges the built UI against.\nStructural only: regions, hierarchy, states. Never pixel design.\n\n```wireframe\n┌ top bar: name · add files · export ──────────────────┐\n├──────────────────────────────────────────────────────┤\n│ page stream (thumbnails, every source, in order)     │\n│ ┌────┐ ┌────┐ ┌────┐ ┌────┐                          │\n│ │ p1 │ │ p2 │ │ p3 │ │ …  │   drag / arrow keys      │\n│ └────┘ └────┘ └────┘ └────┘   to reorder             │\n│   under each page: file and page · earlier · number  │\n│             · later · rotate · remove                │\n│ after a removal: a bar that puts the page back       │\n│ foot: how many pages from how many files · licences  │\n└──────────────────────────────────────────────────────┘\nstates: empty (a first screen of its own: the privacy promise, add files)\n     → loading → ready → exporting → saved\n     → error (readable words, session survives)\n```\n\n**Rubric** (comparison, never appraisal): (1) regions — a toolbar carrying add\nand export, one dominant page stream; (2) hierarchy — thumbnails dominate,\nper-page controls stay secondary; (3) states — each captured state visually\ndistinct and legible: empty invites, error reads as words, not wreckage;\n(4) drift — nothing load-bearing on screen that the shape does not declare.",
        "wireframe": "┌ top bar: name · add files · export ──────────────────┐\n├──────────────────────────────────────────────────────┤\n│ page stream (thumbnails, every source, in order)     │\n│ ┌────┐ ┌────┐ ┌────┐ ┌────┐                          │\n│ │ p1 │ │ p2 │ │ p3 │ │ …  │   drag / arrow keys      │\n│ └────┘ └────┘ └────┘ └────┘   to reorder             │\n│   under each page: file and page · earlier · number  │\n│             · later · rotate · remove                │\n│ after a removal: a bar that puts the page back       │\n│ foot: how many pages from how many files · licences  │\n└──────────────────────────────────────────────────────┘",
        "states": [
          "empty",
          "loading",
          "ready",
          "exporting",
          "saved",
          "error"
        ]
      },
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [],
      "checks": [
        {
          "id": "c1",
          "claim": "keyboard-only reorder works — grab, move, drop with arrow keys",
          "method": "code",
          "who": null,
          "evidence": "tests/kbd.spec.ts",
          "reads": [],
          "state": "pass",
          "stamp": "730de09e9b2d30",
          "principal": "cli"
        },
        {
          "id": "c2",
          "claim": "the built UI realizes the wireframe — regions, hierarchy, per-state distinctness — judged on the screenshot audit set against ## The shape's rubric",
          "method": "agent",
          "who": null,
          "evidence": "tests/ui-audit/",
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        },
        {
          "id": "c3",
          "claim": "it feels like moving paper: instant, certain, no ghost jumps",
          "method": "human",
          "who": null,
          "evidence": null,
          "reads": [],
          "state": "open",
          "stamp": null,
          "principal": null
        }
      ],
      "needs": [
        "assemble-core"
      ],
      "children": [],
      "for": [
        "the-assembler"
      ],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [
        "2026-12-25 the agent check is open again: its mark was earned in the August trial, and every mark is earned again in this repository. The screens it judged are in `tests/ui-audit/`",
        "2026-08-18 UIDESIGN-1 pilot: the vision judge (a separate agent, never the builder) compared the screenshot audit set (empty/ready/error; loading/exporting uncaptured — sub-second transients) against The shape's rubric — PASS, with real teeth: found the rotate/delete controls always-visible where the shape declared hover/focus (drift to reconcile, UI or shape — owner's taste call), noted static shots cannot prove reorder motion, flagged the empty state's text-only drop affordance. Stamped via --judge; full rationale in the session record",
        "2026-07-02 scope-out: no zoom/preview modal in the first pass — thumbnails must carry recognition on their own before we add escape hatches"
      ],
      "releases": null,
      "release": null,
      "state": "open",
      "proof": {
        "from": [
          "organizer-ui"
        ],
        "pass": 1,
        "claimed": 0,
        "fail": 0,
        "human": 1,
        "open": 1
      },
      "capture": null
    },
    {
      "id": "the-assembler",
      "kind": "persona",
      "title": "Runa, the assembler — deadline work with other people's documents",
      "dek": "The person the pack lands on: an EA, an ops lead, a consultant, a grant writer.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "She did not write any piece, and she is accountable for the whole. She works in bursts against deadlines, in the gap between \"everyone sent me their part\" and \"one clean file goes out.\"",
          "blocks": []
        },
        {
          "heading": "The moment",
          "text": "Sunday, 21:40. The folder holds memo.docx, budget.xlsx, deck.pptx and two signed PDFs; the board reads at nine. Runa knows the merge sites — she has used them for conference agendas and travel confirmations. She also knows what's in the budget tab, because she built it: names, salaries, one severance still under negotiation.\n\nSo the real options are: print everything to PDF one file at a time and pray the page order holds, or upload the salaries to a site whose privacy policy she has never read, at the exact moment she's too tired to read it. In her words, as we imagine them: *\"I just need it to be one file.\"* — *\"I can't upload this one.\"* — *\"The deck changed again.\"*\n\nShe is not asking for a document editor. The pieces are finished. What's missing is the last honest step: making them one thing, in order, on her machine.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [
        {
          "text": "When the pack is due tomorrow and the pieces arrive in four formats, I want to fuse them into one clean PDF in minutes, so I can send a single document that looks deliberate.",
          "source": "guessed",
          "id": null
        },
        {
          "text": "When a file holds salaries or signatures, I want everything to happen on my own machine, so I never have to wonder where an upload went.",
          "source": "guessed",
          "id": null
        },
        {
          "text": "When one piece changes at the last minute, I want to swap just those pages, so the deadline survives the change.",
          "source": "guessed",
          "id": null
        },
        {
          "text": "When the export finishes, I want to trust the page order without paging through all of it, so sending it isn't a leap of faith.",
          "source": "guessed",
          "id": null
        }
      ],
      "signals": [],
      "checks": [],
      "needs": [],
      "children": [],
      "for": [],
      "jobEdges": [],
      "solvedBy": [],
      "tried": [],
      "releases": null,
      "release": null,
      "state": "desc",
      "proof": {
        "from": [],
        "pass": 0,
        "claimed": 0,
        "fail": 0,
        "human": 0,
        "open": 0
      },
      "capture": null
    },
    {
      "id": "the-upload-tax",
      "kind": "opportunity",
      "title": "The upload tax — merging documents costs a copy of the documents",
      "dek": "Every mainstream \"combine PDFs\" tool is a server with a dropbox: to merge the files you must first hand them over.",
      "narrative": [
        {
          "heading": "Why it exists",
          "text": "For exactly the documents that most need combining — contracts, budgets, medical records, signed anything — that is a tax people pay wincing, or a task that quietly stays undone.",
          "blocks": []
        },
        {
          "heading": "Why it persists",
          "text": "Conversion has always been the excuse: turning Word and PowerPoint into PDF took a real layout engine, and real engines lived on servers. So the whole category settled into upload-shaped tools, and users settled into either trusting them or suffering the print-to-PDF shuffle. Both halves of that excuse have now expired — page assembly was always possible client-side, and the layout engines themselves now run in the browser.\n\nThe tax lands hardest at the worst moment: deadline pressure is when people are least able to vet a privacy policy and most likely to upload something they shouldn't. The pain isn't hypothetical carelessness — it's a structural mismatch between when the tools demand trust and when people have attention to give it.",
          "blocks": []
        }
      ],
      "shape": null,
      "flow": null,
      "capability": null,
      "view": null,
      "devices": [],
      "jobs": [],
      "signals": [
        "metric: sessions that assemble two or more sources into one export with **zero** network requests carrying file bytes — target 100%, verifiable in a network trace",
        "risk: browser memory ceilings make very large packs fail in ways that read as \"broken\" rather than \"too big\" — the ceiling must be announced, not discovered",
        "risk: office-to-PDF fidelity below \"send it\" quality pushes users straight back to upload tools — privacy lost to polish"
      ],
      "checks": [],
      "needs": [],
      "children": [],
      "for": [
        "the-assembler"
      ],
      "jobEdges": [],
      "solvedBy": [
        "redeckr",
        "assemble-core",
        "convert-engine"
      ],
      "tried": [],
      "releases": null,
      "release": null,
      "state": "desc",
      "proof": {
        "from": [],
        "pass": 0,
        "claimed": 0,
        "fail": 0,
        "human": 0,
        "open": 0
      },
      "capture": null
    }
  ],
  "gaps": [],
  "plan": {
    "period": "Who and why",
    "question": {
      "gap": {
        "rule": "job-unsourced",
        "page": "the-assembler",
        "line": 17,
        "message": "#the-assembler's job \"When the pack is due tomorrow and the pieces arrive in four formats, I want to fuse them into one clean PDF in minutes, so I can send a single document that looks deliberate.\" is a guess"
      },
      "recommend": "end the job's line on docs/tend/the-assembler.tend.html with ` · from <where you heard it>` (an interview, a ticket, a week of your own use) in place of ` · guessed`, once someone has said it; or, to leave it as it is, say why: `tend tried docs/tend/the-assembler.tend.html \"job-unsourced: <why it waits>\"`",
      "why": "A job with a source is evidence; a guess is a bet to check before building on it.",
      "ask": "\"When the pack is due tomorrow and the pieces arrive in four formats, I want to fuse them into one clean PDF in minutes\" is still a guess. How could we find out?",
      "suggest": "Ask Runa, the assembler about the last time it happened, or watch them."
    },
    "fix": {
      "gap": {
        "rule": "job-no-id",
        "page": "the-assembler",
        "line": 17,
        "message": "#the-assembler's job \"When the pack is due tomorrow and the pieces arrive in four formats, I want to fuse them into one clean PDF in minutes, so I can send a single document that looks deliberate.\" has no id, so no feature can name it"
      },
      "recommend": "give the job an id as the story's last word, before its source (`… so I can … #<job-id> · from …`), and name it in the `## For #the-assembler#<job-id>` of the feature that does it; or, to leave it as it is, say why: `tend tried docs/tend/the-assembler.tend.html \"job-no-id: <why it waits>\"`",
      "why": "A feature names the job it serves by its id, so a job without one cannot be served on the record."
    },
    "open": 9,
    "fixes": 5
  }
};
