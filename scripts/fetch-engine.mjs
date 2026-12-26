// Put the conversion engine into public/engine/, which git ignores.
//
// The engine is LibreOffice compiled to WebAssembly, published by allotropia
// on the ZetaOffice CDN, and driven through zetajs, which npm installs. The app
// serves all of it from its own origin.
//
// The CDN has one address, "latest", so engine-pin.json says which build this
// app was tested with. A file that does not match its SHA-256 is refused.
//
// Two of the files are larger than a static host takes, 162 and 100 MB. They are
// compressed and cut into pieces: soffice.wasm.1, soffice.wasm.2 and so on. The
// app puts them together again (src/engine/client.ts). That makes 83 MB.
//
// The engine has no letters for Thai, Chinese, emoji and many more. The fonts for
// those come from the Noto project, pinned in the same way. The app gives the
// engine the ones that a document needs (src/core/letters.ts).
//
// engine.json holds the version, the sizes of the pieces, and which characters
// the engine and each font can draw. It is written last. The app looks for it
// before it starts the engine, so an interrupted download reads as "not
// installed".
//
// Run: node scripts/fetch-engine.mjs   (files already in place are kept)
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import pin from './engine-pin.json' with { type: 'json' }
import { coverageOf } from './font-coverage.mjs'

/**
 * @typedef {object} EnginePin
 * @property {string} version
 * @property {string} source the address the files are under
 * @property {{ name: string, bytes: number, sha256: string }[]} files
 * @property {{ name: string, family: string, role?: string, bytes: number, sha256: string, source: string }[]} fonts
 */

/** The largest file to serve, in bytes. Cloudflare's static hosting takes 25 MiB. */
const LARGEST = 20_000_000

/** Cut the compressed file at `path` into pieces, and give their sizes.
 *  @param {string} path @param {string} folder @param {string} name @param {number} largest */
async function pack(path, folder, name, largest) {
  const packed = await promisify(gzip)(await readFile(path), { level: 9 })
  for (let at = 0; at < packed.length; at += largest) {
    await writeFile(join(folder, `${name}.${at / largest + 1}`), packed.subarray(at, at + largest))
  }
}

/** The pieces of a file, in order. @param {string} folder @param {string} name */
async function piecesOf(folder, name) {
  const pieces = []
  for (let path = join(folder, `${name}.1`); existsSync(path); path = join(folder, `${name}.${pieces.length + 1}`)) {
    pieces.push(await readFile(path))
  }
  return pieces
}

/** A file put together again from its pieces.
 *  @param {string} folder @param {string} name @returns {Promise<Buffer>} */
export async function unpacked(folder, name) {
  return promisify(gunzip)(Buffer.concat(await piecesOf(folder, name)))
}

/** What the engine can draw with the fonts inside it. They are in the archive
 *  soffice.data, and the metadata says where.
 *  @param {string} lowa */
async function ownCoverage(lowa) {
  /** @type {{ files: { filename: string, start: number, end: number }[] }} */
  const { files } = JSON.parse(await readFile(join(lowa, 'soffice.data.js.metadata'), 'utf8'))
  const data = await unpacked(lowa, 'soffice.data')
  return coverageOf(...files
    .filter(({ filename }) => /\/fonts\/.*\.(?:ttf|otf)$/.test(filename))
    .map(({ start, end }) => data.subarray(start, end)))
}

/** The build would copy anything else in there onto the site.
 *  @param {string} folder @param {Set<string>} belongs */
async function refuseStrays(folder, belongs) {
  const strays = (await readdir(folder)).filter((name) => !belongs.has(name))
  if (strays.length > 0) throw new Error(`Not part of this engine, move them away: ${strays.join(', ')} in ${folder}`)
}

/** @param {string} path */
async function sha256(path) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** Download to a file beside `target`, and hand that to `keep` once it is whole.
 *  @param {string} url @param {string} target @param {string} expected
 *  @param {(partial: string) => Promise<void>} keep */
async function download(url, target, expected, keep) {
  const partial = `${target}.part`
  try {
    const response = await fetch(url)
    if (!response.ok || response.body === null) throw new Error(`GET ${url} answered ${response.status}`)
    await pipeline(response.body, createWriteStream(partial))
    const actual = await sha256(partial)
    if (actual !== expected) {
      throw new Error(`${url} is not the build this app was tested with.\n`
        + `  expected SHA-256 ${expected}\n  received SHA-256 ${actual}\n`
        + 'docs/engineering.md says how to move to another build.')
    }
    await keep(partial)
  } finally {
    await rm(partial, { force: true })
  }
}

/**
 * @param {EnginePin} wanted
 * @param {string} engineDir where /engine/ is served from
 * @param {string} runtimeDir the folder of the zetajs package that holds its scripts
 * @param {(line: string) => void} say
 * @param {number} [largest] a larger file is cut into pieces of this size
 */
export async function installEngine(wanted, engineDir, runtimeDir, say, largest = LARGEST) {
  const manifest = join(engineDir, 'engine.json')
  const unfinished = join(engineDir, 'engine.unfinished.json')
  const lowa = join(engineDir, 'lowa')
  const letters = join(engineDir, 'fonts')
  await mkdir(lowa, { recursive: true })
  await mkdir(letters, { recursive: true })
  await mkdir(join(engineDir, 'zeta'), { recursive: true })
  if (existsSync(manifest)) await rename(manifest, unfinished)

  for (const name of ['zeta.js', 'zetaHelper.js']) {
    await copyFile(join(runtimeDir, name), join(engineDir, 'zeta', name))
  }
  /** @type {Record<string, number[]>} */
  const pieces = {}
  const belongs = new Set()
  for (const { name, bytes, sha256: expected } of wanted.files) {
    const target = join(lowa, name)
    const isCut = bytes > largest
    const isWhole = isCut
      ? await unpacked(lowa, name).then((body) => createHash('sha256').update(body).digest('hex') === expected, () => false)
      : existsSync(target) && await sha256(target) === expected
    if (isWhole) {
      say(`${name}: in place`)
    } else {
      say(`${name}: downloading, ${(bytes / 1e6).toFixed(1)} MB once unpacked`)
      await download(wanted.source + name, target, expected, (partial) => (
        isCut ? pack(partial, lowa, name, largest) : rename(partial, target)
      ))
    }
    if (isCut) pieces[name] = (await piecesOf(lowa, name)).map((piece) => piece.length)
    for (const own of pieces[name]?.map((_, index) => `${name}.${index + 1}`) ?? [name]) belongs.add(own)
  }

  await refuseStrays(lowa, belongs)

  const fonts = []
  for (const { source, sha256: expected, ...font } of wanted.fonts) {
    const target = join(letters, font.name)
    if (existsSync(target) && await sha256(target) === expected) {
      say(`${font.name}: in place`)
    } else {
      say(`${font.name}: downloading, ${(font.bytes / 1e6).toFixed(1)} MB`)
      await download(source, target, expected, (partial) => rename(partial, target))
    }
    fonts.push({ ...font, covers: coverageOf(await readFile(target)) })
  }
  await refuseStrays(letters, new Set(wanted.fonts.map(({ name }) => name)))

  const covers = await ownCoverage(lowa)
  await writeFile(unfinished, `${JSON.stringify({ version: wanted.version, pieces, covers, fonts })}\n`)
  await rename(unfinished, manifest)
  say(`engine ${wanted.version} is ready`)
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  await installEngine(
    pin,
    join(root, 'public', 'engine'),
    join(root, 'node_modules', 'zetajs', 'source'),
    (line) => console.log(line),
  )
}
