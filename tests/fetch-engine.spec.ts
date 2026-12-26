/** Installing the engine: nothing half-done may look finished.
 *
 *  A small stand-in for the download is served from this machine. Only the
 *  sizes differ from the real one; the script, the checks and the files on disk
 *  are the same. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installEngine, unpacked, type EnginePin } from '../scripts/fetch-engine.mjs'
import { coverageOf } from '../scripts/font-coverage.mjs'
import { listen } from '../scripts/static-server.mjs'

const runtimeDir = fileURLToPath(new URL('../node_modules/zetajs/source', import.meta.url))

/** The part of a font that says what it can draw: the characters from `first` to
 *  `last`. */
function tinyFont(first: number, last: number): Buffer {
  const font = Buffer.alloc(68)
  font.writeUInt16BE(1, 4) // one table,
  font.write('cmap', 12)
  font.writeUInt32BE(28, 20) // which starts here
  font.writeUInt16BE(1, 30) // and has one list,
  font.writeUInt16BE(3, 32)
  font.writeUInt16BE(10, 34) // for all of Unicode,
  font.writeUInt32BE(12, 36)
  font.writeUInt16BE(12, 40) // in form 12,
  font.writeUInt32BE(1, 52) // with one run.
  font.writeUInt32BE(first, 56)
  font.writeUInt32BE(last, 60)
  font.writeUInt32BE(1, 64)
  return font
}

const INSIDE = [Buffer.from('a page of settings'), tinyFont(65, 90), tinyFont(80, 100)]
const NAMES = ['/share/fonts/fonts.conf', '/share/fonts/truetype/One.ttf', '/share/fonts/truetype/Two.otf']
const PROGRAM = new Map([
  ['/soffice.js', Buffer.from('var Module=1')],
  ['/soffice.wasm', Buffer.from('\0asm and the rest of it')],
  ['/soffice.data', Buffer.concat(INSIDE)],
  ['/soffice.data.js.metadata', Buffer.from(JSON.stringify({
    files: INSIDE.map((body, index) => {
      const start = INSIDE.slice(0, index).reduce((sum, before) => sum + before.length, 0)
      return { filename: NAMES[index], start, end: start + body.length }
    }),
  }))],
])
const LETTERS = new Map([['/far/away/Thai.ttf', tinyFont(0xe01, 0xe3a)]])
const FILES = new Map([...PROGRAM, ...LETTERS])
/** The script fits in one file of this size, and the program does not. */
const LARGEST = 20
const sha256 = (body: Buffer): string => createHash('sha256').update(body).digest('hex')

let served: string[]
let server: Server
let pin: EnginePin
let dir: string

beforeEach(async () => {
  served = []
  const listening = await listen([FILES], (file) => served.push(file.path))
  server = listening.server
  pin = {
    version: 'test-build',
    source: `${listening.origin}/`,
    // The list of what is in the archive is small in the real engine too.
    files: [...PROGRAM].map(([path, body]) => ({
      name: path.slice(1),
      bytes: path.endsWith('.metadata') ? 1 : body.length,
      sha256: sha256(body),
    })),
    fonts: [...LETTERS].map(([path, body]) => ({
      name: 'Thai.ttf',
      family: 'Thai',
      bytes: body.length,
      sha256: sha256(body),
      source: listening.origin + path,
    })),
  }
  dir = await mkdtemp(join(tmpdir(), 'redeckr-engine-'))
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => { server.close(resolve) })
  await rm(dir, { recursive: true, force: true })
})

const install = (wanted: EnginePin): Promise<void> => installEngine(wanted, dir, runtimeDir, () => {}, LARGEST)
const manifest = async (): Promise<unknown> => JSON.parse(await readFile(join(dir, 'engine.json'), 'utf8'))
const program = (): Promise<Buffer> => unpacked(join(dir, 'lowa'), 'soffice.wasm')

it('puts every file in place, and fetches none of them twice', async () => {
  await install(pin)
  expect(await readFile(join(dir, 'lowa/soffice.js'))).toEqual(FILES.get('/soffice.js'))
  expect(await program()).toEqual(FILES.get('/soffice.wasm'))
  expect((await readdir(join(dir, 'zeta'))).sort()).toEqual(['zeta.js', 'zetaHelper.js'])

  expect(await readFile(join(dir, 'fonts/Thai.ttf'))).toEqual(LETTERS.get('/far/away/Thai.ttf'))

  await install(pin)
  expect(served).toEqual([...FILES.keys()])
})

it('cuts a large file into pieces that any host will take, and says how large they are', async () => {
  await install(pin)
  const pieces = (await readdir(join(dir, 'lowa'))).filter((name) => name.startsWith('soffice.wasm')).sort()
  expect(pieces).toEqual(['soffice.wasm.1', 'soffice.wasm.2', 'soffice.wasm.3'])
  const sizes = await Promise.all(pieces.map(async (name) => (await readFile(join(dir, 'lowa', name))).length))
  expect(Math.max(...sizes)).toBe(LARGEST)
  expect(await manifest()).toMatchObject({ version: 'test-build', pieces: { 'soffice.wasm': sizes } })
})

it('says which letters the engine can draw, and which each font adds', async () => {
  await install(pin)
  expect(await manifest()).toMatchObject({
    covers: [65, 100],
    fonts: [{ name: 'Thai.ttf', family: 'Thai', bytes: 68, covers: [0xe01, 0xe3a] }],
  })
})

it('reads the letters of a real font', () => {
  const liberation = readFileSync(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url))
  const ranges = coverageOf(liberation)
  const draws = (text: string): boolean => Array.from(text).every((character) => {
    const code = character.codePointAt(0) ?? 0
    return ranges.some((first, index) => index % 2 === 0 && first <= code && code <= (ranges[index + 1] ?? 0))
  })
  expect(draws('Résumé Ωμέγα Привет €')).toBe(true)
  expect(['ก', '一', '😀'].filter(draws)).toEqual([])
})

it('replaces a file that was damaged on disk', async () => {
  await install(pin)
  await writeFile(join(dir, 'lowa/soffice.js'), 'var Mod')
  await install(pin)
  expect(await readFile(join(dir, 'lowa/soffice.js'))).toEqual(FILES.get('/soffice.js'))

  await writeFile(join(dir, 'lowa/soffice.wasm.2'), 'something else')
  await writeFile(join(dir, 'fonts/Thai.ttf'), 'half a fo')
  await install(pin)
  expect(await program()).toEqual(FILES.get('/soffice.wasm'))
  expect(await readFile(join(dir, 'fonts/Thai.ttf'))).toEqual(LETTERS.get('/far/away/Thai.ttf'))
})

it('refuses a build other than the pinned one, and does not call the engine installed', async () => {
  await install(pin)
  const changed = <T extends { name: string }>(files: T[], name: string): T[] =>
    files.map((file) => (file.name === name ? { ...file, sha256: '0'.repeat(64) } : file))

  for (const other of [
    { ...pin, files: changed(pin.files, 'soffice.wasm') },
    { ...pin, fonts: changed(pin.fonts, 'Thai.ttf') },
  ]) {
    await expect(install(other)).rejects.toThrow(/not the build this app was tested with/)
    expect(await readdir(dir)).not.toContain('engine.json')
  }
  expect((await readdir(join(dir, 'lowa'))).filter((name) => name.endsWith('.part'))).toEqual([])
})
