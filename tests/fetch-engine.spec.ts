/** Installing the engine: nothing half-done may look finished.
 *
 *  A small stand-in for the download is served from this machine. Only the
 *  sizes differ from the real one; the script, the checks and the files on disk
 *  are the same. */
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installEngine, unpacked, type EnginePin } from '../scripts/fetch-engine.mjs'
import { listen } from '../scripts/static-server.mjs'

const runtimeDir = fileURLToPath(new URL('../node_modules/zetajs/source', import.meta.url))
const FILES = new Map([
  ['/soffice.js', Buffer.from('var Module=1')],
  ['/soffice.wasm', Buffer.from('\0asm and the rest of it')],
])
/** The script fits in one file of this size, and the program does not. */
const LARGEST = 20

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
    files: [...FILES].map(([path, body]) => ({
      name: path.slice(1),
      bytes: body.length,
      sha256: createHash('sha256').update(body).digest('hex'),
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
const program = (): Promise<Buffer> => unpacked(join(dir, 'lowa'), 'soffice.wasm')

it('puts every file in place, and fetches none of them twice', async () => {
  await install(pin)
  expect(await readFile(join(dir, 'lowa/soffice.js'))).toEqual(FILES.get('/soffice.js'))
  expect(await program()).toEqual(FILES.get('/soffice.wasm'))
  expect((await readdir(join(dir, 'zeta'))).sort()).toEqual(['zeta.js', 'zetaHelper.js'])

  await install(pin)
  expect(served).toEqual(['/soffice.js', '/soffice.wasm'])
})

it('cuts a large file into pieces that any host will take, and says how large they are', async () => {
  await install(pin)
  const pieces = (await readdir(join(dir, 'lowa'))).filter((name) => name !== 'soffice.js').sort()
  expect(pieces).toEqual(['soffice.wasm.1', 'soffice.wasm.2', 'soffice.wasm.3'])
  const sizes = await Promise.all(pieces.map(async (name) => (await readFile(join(dir, 'lowa', name))).length))
  expect(Math.max(...sizes)).toBe(LARGEST)
  expect(JSON.parse(await readFile(join(dir, 'engine.json'), 'utf8')))
    .toEqual({ version: 'test-build', pieces: { 'soffice.wasm': sizes } })
})

it('replaces a file that was damaged on disk', async () => {
  await install(pin)
  await writeFile(join(dir, 'lowa/soffice.js'), 'var Mod')
  await install(pin)
  expect(await readFile(join(dir, 'lowa/soffice.js'))).toEqual(FILES.get('/soffice.js'))

  await writeFile(join(dir, 'lowa/soffice.wasm.2'), 'something else')
  await install(pin)
  expect(await program()).toEqual(FILES.get('/soffice.wasm'))
})

it('refuses a build other than the pinned one, and does not call the engine installed', async () => {
  await install(pin)
  const [script, wasm] = pin.files
  if (script === undefined || wasm === undefined) throw new Error('the stand-in has two files')
  const other: EnginePin = { ...pin, files: [script, { ...wasm, sha256: '0'.repeat(64) }] }

  await expect(install(other)).rejects.toThrow(/not the build this app was tested with/)
  expect(await readdir(dir)).not.toContain('engine.json')
  expect((await readdir(join(dir, 'lowa'))).filter((name) => name.endsWith('.part'))).toEqual([])
})
