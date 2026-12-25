// Put the conversion engine into public/engine/, which git ignores.
//
// The engine is LibreOffice compiled to WebAssembly, published by allotropia
// on the ZetaOffice CDN, and driven through zetajs, which npm installs. The app
// serves all of it from its own origin.
//
// The CDN has one address, "latest", so engine-pin.json says which build this
// app was tested with. A file that does not match its SHA-256 is refused. The
// CDN sends the files compressed (about 53 MB); on disk they are 262 MB.
//
// engine.json is written last. The app looks for it before it starts the
// engine, so an interrupted download reads as "not installed".
//
// Run: node scripts/fetch-engine.mjs   (files already in place are kept)
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pin from './engine-pin.json' with { type: 'json' }

/**
 * @typedef {object} EnginePin
 * @property {string} version
 * @property {string} source the address the files are under
 * @property {{ name: string, bytes: number, sha256: string }[]} files
 */

/** @param {string} path */
async function sha256(path) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** @param {string} url @param {string} target @param {string} expected */
async function download(url, target, expected) {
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
    await rename(partial, target)
  } finally {
    await rm(partial, { force: true })
  }
}

/**
 * @param {EnginePin} wanted
 * @param {string} engineDir where /engine/ is served from
 * @param {string} runtimeDir the folder of the zetajs package that holds its scripts
 * @param {(line: string) => void} say
 */
export async function installEngine(wanted, engineDir, runtimeDir, say) {
  const manifest = join(engineDir, 'engine.json')
  const unfinished = join(engineDir, 'engine.unfinished.json')
  await mkdir(join(engineDir, 'lowa'), { recursive: true })
  await mkdir(join(engineDir, 'zeta'), { recursive: true })
  if (existsSync(manifest)) await rename(manifest, unfinished)

  for (const name of ['zeta.js', 'zetaHelper.js']) {
    await copyFile(join(runtimeDir, name), join(engineDir, 'zeta', name))
  }
  for (const { name, bytes, sha256: expected } of wanted.files) {
    const target = join(engineDir, 'lowa', name)
    if (existsSync(target) && await sha256(target) === expected) {
      say(`${name}: in place`)
      continue
    }
    say(`${name}: downloading, ${(bytes / 1e6).toFixed(1)} MB once unpacked`)
    await download(wanted.source + name, target, expected)
  }

  await writeFile(unfinished, `${JSON.stringify({ version: wanted.version })}\n`)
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
