# reDeckr

A web page that merges PDFs, images and office documents into one PDF inside the browser tab, for people who must hand over one file made of many and do not want to upload them. It is a static site in TypeScript with no server. The licence is MIT.

**State:** the app works. The public site is https://redeckr.com, on GitHub Pages, and every push to `master` that passes all tests goes there.

## Start here

| Doc | Read it for |
|---|---|
| [README.md](README.md) | What it is, how to run it, its limits |
| [docs/architecture.md](docs/architecture.md) | The parts, what each may depend on, what is downloaded when |
| [docs/engineering.md](docs/engineering.md) | Every rule and what holds it, how to test, how to move the engine, hosting |
| [docs/decisions.md](docs/decisions.md) | What was chosen, and why |
| [docs/tend/redeckr.tend.html](docs/tend/redeckr.tend.html) | The map: goals, and which checks are proven or open |
| [docs/accessibility-audit.md](docs/accessibility-audit.md), [docs/fidelity-rubric.md](docs/fidelity-rubric.md) | What the page and the conversion are judged against |
| [.brand/DESIGN.md](.brand/DESIGN.md) | The look the owner approved: colours, type, layout, wording |
| [THIRD-PARTY.md](THIRD-PARTY.md) | Licences of what the app uses, and how the build passes them on |

## Hard rules

What holds each one is in the table in [docs/engineering.md](docs/engineering.md#rules-and-what-holds-them).

- No byte of a person's file leaves the browser tab.
- The trunk is `master`. Work on a branch, and merge only after the checks pass.
- Every behaviour starts as a failing test, seen failing for the right reason. Never delete a failing test.
- No mocks, stubs, TODOs, fallbacks or compatibility shims.
- Nothing private in a tracked file: no secret, no name of a private product, no path from your own computer.
- What people see in the app changes only when the owner has agreed to it.
- A rule written in a doc gets its check in the same change, or says that nothing holds it yet.
- A change fixes every doc it makes false.
- Plain English in docs: short sentences, the conclusion first.

## Test strategy

Times are from a laptop under heavy load, 2026-12-25.

| When | Command | What it runs | Time |
|---|---|---|---|
| While working | `npm test` | quick: the core and the rules of the repository, in Node | 2 s |
| Before each commit | `npm run check` | types and lint, for the app, tests, scripts and workers | 2 s |
| Before a pull request | `npm run test:browser` | the built app in Chromium, without the engine | 7 s |
| When conversion, the engine or `src/sw.js` changed, and before a merge | `npm run test:engine` | the same with the real engine | 38 s |

`npm run test:all` runs all three tiers. `npx vitest run tests/app.spec.ts` runs one file. CI runs all of it on every push to `master` and every pull request. The converter in WebKit runs only for a pull request that touches the app or the engine, on a Mac. Which file is in which tier is in `vitest.config.ts`. There is no cache of built fixtures: building the app takes under a second.

## Setting up

```sh
npm ci
npx playwright install chromium firefox webkit   # for the browser tests
npm run engine                                   # for office files and the engine tests
```

The Node version is in `.node-version`; `npm ci` refuses an older one.
