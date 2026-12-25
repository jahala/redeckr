# Contributing

Thank you for wanting to help. Small, focused changes are the easiest to take in.

The project is under the [MIT licence](LICENSE). What you send in is taken in under the same one.

## Set up

You need Node 26, and three browsers for the tests.

```sh
npm ci
npx playwright install chromium firefox webkit
npm run check          # types and lint
npm test               # the quick tests
npm run test:browser   # the app in Chromium
```

The engine tests need the conversion engine, 262 MB on disk:

```sh
npm run engine
npm run test:engine
```

## Make a change

1. Write a test that fails, and see it fail for the right reason. A bug fix needs one too.
2. Make the change. Match the style of the file you are in.
3. Run `npm run check`, `npm test` and `npm run test:browser`. If you touched `src/engine/`, `public/engine/`, `src/core/office.ts` or `src/core/spreadsheet.ts`, run the engine tests as well.
4. Fix every document your change makes false, in the same pull request.
5. In the pull request, say what changed, why, and how to see it.

Please open an issue first for a new feature, a new dependency, or anything that changes how the page looks. [.brand/DESIGN.md](.brand/DESIGN.md) describes the look.

[docs/architecture.md](docs/architecture.md) shows where things live, and [docs/engineering.md](docs/engineering.md) lists the rules and the test that holds each one.

## Two rules that do not bend

- No byte of a person's file leaves the browser. A change that needs the network for a document will not be accepted.
- Never put a real document in an issue or in the tests. Describe it, or make a small one that shows the same fault.
