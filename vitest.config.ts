import { defineConfig } from 'vitest/config'

/** These drive the built app in Chromium. */
const BROWSER = [
  'a11y',
  'app',
  'board',
  'count',
  'first-paint',
  'form-letters',
  'look',
  'matches-screen',
  'no-webgl',
  'offline',
  'pages',
  'previews',
  'privacy',
  'provisioning',
  'restricted',
  'scans',
  'states',
  'unsaved-work',
  'update',
].map((name) => `tests/${name}.spec.ts`)

/** These also need the conversion engine (scripts/fetch-engine.mjs). */
const ENGINE = [
  'ask',
  'cache',
  'convert',
  'import-docx',
  'import-pptx',
  'import-xlsx',
  'interrupted-download',
  'lazy',
  'letters-office',
  'oom',
  'other-browsers',
  'pages-office',
  'privacy-office',
].map((name) => `tests/${name}.spec.ts`)

/** The browser tests build the app themselves. Vitest runs with NODE_ENV=test,
 *  which would give them a different build from the one `npm run build` makes. */
const env = { NODE_ENV: 'production' }

export default defineConfig({
  test: {
    projects: [
      // Everything else is quick, so a new test runs in the default command
      // unless somebody says that it needs more.
      { test: { name: 'quick', include: ['tests/*.spec.ts'], exclude: [...BROWSER, ...ENGINE] } },
      { test: { name: 'browser', include: BROWSER, env, testTimeout: 120_000, hookTimeout: 120_000 } },
      {
        test: {
          name: 'engine',
          include: ENGINE,
          env,
          globalSetup: 'tests/require-engine.ts',
          testTimeout: 300_000,
          hookTimeout: 300_000,
        },
      },
    ],
  },
})
