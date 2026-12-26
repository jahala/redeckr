/** Rules about the repository itself.
 *
 *  A rule that reads text must show that it still finds what it looks for, so
 *  each check here is a function, run once on a sample it has to flag. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import enginePin from '../scripts/engine-pin.json' with { type: 'json' }

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string): string => readFileSync(join(root, path), 'latin1')

/** What git tracks, and what it would track after the next `git add`. */
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((path) => path !== '' && existsSync(join(root, path)))

/** Paths a document links to, or names in code marks, that are not there. */
function missingPaths(doc: string, text: string): string[] {
  const links = [...text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)]
    .map(([, target = '']) => target)
    .filter((target) => !/^[a-z]+:/.test(target))
    .filter((target) => !existsSync(join(root, dirname(doc), target)))
  const named = [...text.matchAll(/`((?:src|tests|scripts|docs|public|\.github)\/[\w./*-]*)`/g)]
    .map(([, target = '']) => target)
    .filter((target) => !existsSync(join(root, target)))
    // Put there by scripts/fetch-engine.mjs, so a fresh clone does not have it.
    .filter((target) => !/^public\/engine\/(lowa|fonts|zeta|engine\.json)/.test(target))
  return [...links, ...named].map((target) => `${doc} names ${target}`)
}

/** Paths from somebody's own computer, and keys. */
function privateThings(text: string): string[] {
  const home = /(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)[A-Za-z][\w.-]*/g
  const key = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:ghp|gho|github_pat|sk|AKIA)[-_A-Za-z0-9]{16,}/g
  return [...text.matchAll(home), ...text.matchAll(key)].map(([found]) => found)
}

/** What a file in src/core/ imports that it may not know about. */
function outwardImports(source: string): string[] {
  return [...source.matchAll(/(?:from|import\()\s*'([^']+)'/g)]
    .map(([, target = '']) => target)
    .filter((target) => !target.startsWith('./') && target !== 'pdf-lib')
}

it('documents name only what exists', () => {
  expect(missingPaths('docs/x.md', '[a](gone.md) `src/gone.ts` [b](https://example.com) `src/core/`'))
    .toEqual(['docs/x.md names gone.md', 'docs/x.md names src/gone.ts'])

  // A finding is a record of its day: it may name what has since been removed.
  const docs = files.filter((path) => path.endsWith('.md') && !path.startsWith('docs/findings/'))
  expect(docs).toContain('README.md')
  expect(docs.flatMap((doc) => missingPaths(doc, readFileSync(join(root, doc), 'utf8')))).toEqual([])
})

it('the brief for agents stays short enough to read', () => {
  expect(read('AGENTS.md').split('\n').length).toBeLessThan(150)
})

it('nothing private is committed', () => {
  const home = ['', 'Users', 'someone', 'project'].join('/')
  expect(privateThings(`see ${home} and ${'ghp'}_${'a'.repeat(36)}`)).toHaveLength(2)

  // tend's own page renderer carries an example of such a path.
  const ours = files.filter((path) => path !== 'docs/tend/loop.js')
  expect(ours.flatMap((path) => privateThings(read(path)).map((found) => `${path}: ${found}`))).toEqual([])
})

/** Waits that wait for nothing. Playwright takes the promise of an async condition
 *  for a yes. `expect.poll` with `page.evaluate` does wait. */
const emptyWaits = (source: string): string[] => source.match(/waitForFunction\(\s*async\b/g) ?? []

it('no test waits for an async condition in a way that does not wait', () => {
  const wait = 'page.waitForFunction('
  expect(emptyWaits(`${wait}async () => false) ${wait}() => false)`)).toHaveLength(1)

  const tests = files.filter((path) => path.startsWith('tests/') && path.endsWith('.ts'))
  expect(tests.filter((path) => emptyWaits(read(path)).length > 0)).toEqual([])
})

it('the public site gets the two headers that the converter needs', () => {
  const forEveryFile = /^\/\*\n((?: {2}.+\n)+)/m.exec(read('public/_headers'))?.[1]?.trim().split(/\n\s*/)
  expect(forEveryFile).toEqual(['Cross-Origin-Opener-Policy: same-origin', 'Cross-Origin-Embedder-Policy: require-corp'])
})

it('the engine is not committed', () => {
  const isEngine = (path: string): boolean =>
    [...enginePin.files, ...enginePin.fonts].some(({ name }) => (path.split('/').at(-1) ?? '').startsWith(name))
  expect(isEngine('dist/engine/lowa/soffice.wasm.1')).toBe(true)
  expect(isEngine('dist/engine/fonts/NotoSansThai-Regular.ttf')).toBe(true)
  expect(files.filter(isEngine)).toEqual([])
})

it('no script is hidden from the type checker', () => {
  // TypeScript reads name.d.ts in the place of name.js, and then never looks at
  // the script.
  const hidden = (paths: readonly string[]): string[] => paths.filter((path) => paths.includes(path.replace(/\.js$/, '.d.ts')) && path.endsWith('.js'))
  expect(hidden(['src/a.js', 'src/a.d.ts', 'src/b.js'])).toEqual(['src/a.js'])
  expect(hidden(files)).toEqual([])
})

it('the core knows nothing of the page or the engine', () => {
  expect(outwardImports("import a from '../ui/a'\nimport b from './b'\nawait import('zetajs')"))
    .toEqual(['../ui/a', 'zetajs'])

  const core = files.filter((path) => path.startsWith('src/core/'))
  expect(core.length).toBeGreaterThan(0)
  expect(core.flatMap((path) => outwardImports(read(path)).map((target) => `${path}: ${target}`))).toEqual([])
})

it('every version and size is said the same way everywhere', () => {
  const lock = JSON.parse(read('package-lock.json')) as { version: string; packages: Record<string, { version: string }> }
  const { version } = JSON.parse(read('package.json')) as { version: string }
  expect([lock.version, lock.packages['']?.version]).toEqual([version, version])

  const thirdParty = read('THIRD-PARTY.md')
  for (const name of ['pdf-lib', 'pdfjs-dist', 'zetajs', '@neslinesli93/qpdf-wasm']) {
    expect(thirdParty, name).toContain(`| ${lock.packages[`node_modules/${name}`]?.version} |`)
  }
  expect(thirdParty).toContain(`| ${enginePin.version.split('-')[0]} |`)

  const megabytes = Math.round(enginePin.files.reduce((sum, file) => sum + file.bytes, 0) / 1e6)
  expect(read('README.md')).toContain(`${megabytes} MB once unpacked`)
})

/** The names the app had until 2026-12-25, in pieces so that this file has none. */
const OLD_NAMES = [['pdf', 'unifier'].join('-'), ['dec', 'ker'].join('')]

/** The lines that give the app an older name. A line that opens with a date is a
 *  record of that day, and keeps it. */
function oldNames(path: string, text: string): string[] {
  return [path, ...text.split('\n')]
    .filter((line) => OLD_NAMES.some((old) => line.toLowerCase().includes(old)) && !/^\s*(?:- |")\d{4}-\d{2}-\d{2} /.test(line))
    .map((line) => `${path}: ${line.trim().slice(0, 80)}`)
}

it('a shared link shows a picture that is there', () => {
  const site = 'https://redeckr.com/'
  const [, picture = ''] = /<meta property="og:image" content="([^"]+)"/.exec(read('index.html')) ?? []
  expect(picture.startsWith(site), picture).toBe(true)
  // The first bytes of a PNG hold its width and height.
  const png = readFileSync(join(root, 'public', picture.slice(site.length)))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
})

it('an old name is only in dated records', () => {
  for (const old of OLD_NAMES) {
    expect(oldNames('a.md', `the ${old}\n- 2026-08-17 the ${old}\nreDeckr`)).toEqual([`a.md: the ${old}`])
  }

  const records = /^docs\/(?:decisions\.md|findings\/|reviews\/)/
  const ours = files.filter((path) => !records.test(path))
  expect(ours.flatMap((path) => oldNames(path, read(path)))).toEqual([])
})
