// A static file server that behaves like the hosts the app is made for. It
// answers 404 for a file that is not there. It either sends the two cross-origin
// isolation headers the engine depends on, or stands in for GitHub Pages, which
// cannot send them and serves a project from a folder. The browser tests and
// fidelity-render.mjs use it.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { basename, extname, join, normalize, resolve, sep } from 'node:path'

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.metadata': 'application/json',
}

/**
 * A folder on disk, or files held in memory under their URL path.
 * @typedef {string | ReadonlyMap<string, Uint8Array>} Root
 *
 * One file handed out. `bytes` is its size: what went over the wire.
 * @typedef {{ readonly path: string, readonly bytes: number }} ServedFile
 */

/**
 * A build file whose name carries its content hash (`index-CVUlg3Dd.js`) can
 * never change under that name, so it may be cached for good. Every other name
 * is `no-store`. Real hosts do the same, and the byte counts in the tests
 * depend on it: under a blanket `no-store` the service worker would download
 * again what the page had just loaded.
 * @param {string} path
 */
function cacheControl(path) {
  return /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/.test(basename(path))
    ? 'public, max-age=31536000, immutable'
    : 'no-store'
}

/** A page is sent as a page whatever its address: some hosts answer a missing
 *  file with their front page, and a test can put one there to stand for that.
 *  @param {string} path @param {Uint8Array} body */
function contentType(path, body) {
  const start = Buffer.from(body.subarray(0, 15)).toString('latin1').toLowerCase()
  if (start === '<!doctype html>') return MIME['.html']
  return MIME[extname(path)] ?? 'application/octet-stream'
}

/** @param {Root} root @param {string} path */
async function lookUp(root, path) {
  if (typeof root !== 'string') return root.get(path)
  const folder = resolve(root)
  const file = join(folder, normalize(path))
  if (!file.startsWith(folder + sep)) return undefined
  return readFile(file).catch(() => undefined)
}

/**
 * Serve `roots` on a free local port. They are tried in order, so one can be
 * laid over another. `onServed` hears of every file that leaves the server.
 * Bytes are counted here because a browser's own count can be changed by its
 * cache or by a service worker.
 * @param {readonly Root[]} roots
 * `folder` is the address the roots are served under, `/` or like `/name/`.
 * What `onServed` hears starts below it. Without `isolated` the two headers are
 * left out.
 * @param {(file: ServedFile) => void} [onServed]
 * @param {{ folder?: string, isolated?: boolean }} [host]
 * @returns {Promise<{ server: import('node:http').Server, origin: string }>}
 */
export function listen(roots, onServed = () => {}, { folder = '/', isolated = true } = {}) {
  const isolation = isolated
    ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }
    : {}
  /** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
  async function answer(request, response) {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost')
    const below = pathname.startsWith(folder) ? pathname.slice(folder.length - 1) : null
    const path = decodeURIComponent(below ?? '').replace(/\/$/, '/index.html')
    for (const root of below === null ? [] : roots) {
      const body = await lookUp(root, path)
      if (body === undefined) continue
      onServed({ path: below ?? '', bytes: body.byteLength })
      response.writeHead(200, {
        'content-type': contentType(path, body),
        'content-length': body.byteLength,
        ...isolation,
        'cache-control': cacheControl(path),
      })
      response.end(body)
      return
    }
    response.writeHead(404, { 'content-type': 'text/plain' })
    response.end(`not found: ${pathname}`)
  }
  const server = createServer((request, response) => {
    answer(request, response).catch((/** @type {Error} */ error) => response.destroy(error))
  })
  return new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('the server has no port')
      resolvePromise({ server, origin: `http://127.0.0.1:${address.port}${folder.slice(0, -1)}` })
    })
  })
}
