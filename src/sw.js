/* The offline half of the lazy-load contract.
 *
 * Two promises, kept here:
 *   the app can do its job with the network off, from the first load onwards,
 *   and
 *   anything huge is downloaded exactly once, ever.
 *
 * The build ships in tiers and this is where they are told apart:
 *
 *   /assets/  the app itself — the document, its scripts and stylesheet, and
 *             pdf-lib, which is what reads a dropped file and writes the pack.
 *             Cached whole while the first visit is still loading, because
 *             everything after that has to work without a network.
 *   /lazy/    what only some visits need, fetched at the first use and kept
 *             from then on: pdf.js, nearly two megabytes that draw thumbnails
 *             and nothing else, and qpdf, which opens protected PDFs. A page
 *             whose picture has not arrived still merges, reorders, rotates and
 *             exports.
 *   /engine/lowa/  83 MB of LibreOffice, on the same terms.
 *   /engine/       what goes with it: our own part of the converter, and fonts
 *             for the documents that need them. Kept apart, so that a change to
 *             these does not bring the 83 MB again.
 *
 * The files in /lazy/ carry a hash in their names and the engine's do not
 * change within a version, so both are answered from the cache and never asked
 * for again. The app tier is network-first, because it is small and should stay
 * fresh; the cache is its parachute.
 *
 * What is kept, and for how long: each tier has one cache, named after the
 * version of what is in it. The build works the versions out from the
 * files themselves and writes them in as VERSIONS (vite.config.ts), so a change
 * to a tier makes a new worker. When the last tab on the old version closes,
 * the new worker takes over and deletes every cache that is not its own.
 *
 * Cross-origin isolation: LibreOffice-WASM needs SharedArrayBuffer, which needs
 * two headers on the document and on its workers. Some hosts, GitHub Pages among
 * them, cannot send any. So this worker puts them on every answer it gives.
 */

/** What this file runs in. The type checker takes it for any kind of worker. */
const worker = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self))

/** The address of the app: the root of a site, or a folder of it. Everything here
 *  is worked out from where this file is. */
const HOME = new URL('./', worker.location.href).href

const APP_CACHE = `redeckr-app-${VERSIONS.app}`
const LAZY_CACHE = `redeckr-lazy-${VERSIONS.lazy}`
const LIBREOFFICE_CACHE = `redeckr-libreoffice-${VERSIONS.libreoffice}`
const ENGINE_CACHE = `redeckr-engine-${VERSIONS.engine}`
const OURS = new Set([APP_CACHE, LAZY_CACHE, LIBREOFFICE_CACHE, ENGINE_CACHE])

/** The cache a huge file belongs in, or null for the app's own small ones.
 *  Huge files are fetched once, when something needs them, and then kept.
 *  @param {URL} url */
function onDemandCache(url) {
  if (url.href.startsWith(`${HOME}lazy/`)) return LAZY_CACHE
  if (url.href.startsWith(`${HOME}engine/lowa/`)) return LIBREOFFICE_CACHE
  if (url.href.startsWith(`${HOME}engine/`)) return ENGINE_CACHE
  return null
}

/** What the shell is made of. Data — the engine's WebAssembly, a user's file —
 *  is never this; only the app's own scripts, stylesheets and typeface. */
const CODE_URL = /["'`]([^"'`\s<>]+?\.(?:js|mjs|css|woff2))(?:\?[^"'`\s<>]*)?["'`]/g

/**
 * Every same-origin code URL a text names, resolved against where that text
 * came from. One pattern reads the document (`src="/assets/index.js"`) and the
 * chunks it leads to (`import("./pdf-x.js")`, `new URL("worker.js", …)`)
 * alike: a module graph is a graph of strings, and the build has already
 * written every edge of it down. Nothing is enumerated here, so nothing goes
 * stale when the build changes.
 *
 * Two kinds of URL are dropped on purpose:
 *
 * The on-demand tiers, because hauling 83 MB of engine
 * in at install time would undo the whole point of loading them lazily, and
 * would make every visitor who merges two PDFs pay for a converter they never
 * open; they have caches of their own, filled first-hand once they are asked
 * for.
 *
 * This file, because a service worker is not part of the shell it caches. The
 * browser keeps its own copy and decides when to look for a new one; a copy
 * held here would only ever be a stale one, answering the update check with
 * the very version it is meant to replace.
 * @param {string} text
 * @param {string} base
 */
function codeUrlsIn(text, base) {
  /** @type {Set<string>} */
  const urls = new Set()
  for (const match of text.matchAll(CODE_URL)) {
    let url
    try {
      url = new URL(match[1] ?? '', base)
    } catch {
      continue // a string that merely looks like a path
    }
    if (url.origin !== worker.location.origin || onDemandCache(url) !== null) continue
    url.hash = ''
    if (url.href === worker.location.href) continue
    urls.add(url.href)
  }
  return urls
}

/**
 * Cache the document and everything reachable from it, following the graph
 * outwards until nothing new appears.
 *
 * This is what makes the promise "offline after the first *load*" rather than
 * "offline after a first full use": pdf-lib arrives in its own chunk, on
 * demand, and it is what the app reaches for the moment a file is dropped —
 * which is precisely when the network may be gone.
 *
 * A URL that turns out not to exist is dropped without comment: the pattern
 * reads strings, and not every string that looks like a path is one. What
 * matters is that everything that does exist is kept.
 *
 * The document is re-read from the network — it is the one thing that changes
 * under a fixed name, and a stale copy of it would pin the whole app to an old
 * build. The assets it names are taken through the HTTP cache instead, because
 * their names carry their content: the copy the browser downloaded seconds ago
 * to paint this very page is, by construction, the copy meant here. Insisting
 * on the network for those would make every first visit pay twice for the same
 * bytes.
 * @param {Cache} cache
 */
async function cacheShell(cache) {
  const response = await fetch(HOME, { cache: 'reload' })
  if (!response.ok) throw new Error(`shell unavailable: ${response.status}`)
  // Read a clone: the original Response is what gets cached, and a body can
  // only be consumed once — reading it here would leave install nothing to put.
  const html = await response.clone().text()
  await cache.put(HOME, response)

  /** @type {Set<string>} */
  const seen = new Set()
  let frontier = [...codeUrlsIn(html, HOME)]
  while (frontier.length > 0) {
    const fetched = await Promise.all(frontier.map(async (href) => {
      seen.add(href)
      try {
        const asset = await fetch(href)
        if (!asset.ok) return []
        const isScript = /\.m?js$/.test(new URL(href).pathname)
        const text = isScript ? await asset.clone().text() : ''
        await cache.put(href, asset)
        return isScript ? [...codeUrlsIn(text, href)] : []
      } catch {
        return [] // one unreachable asset must not cost the visitor the rest
      }
    }))
    frontier = [...new Set(fetched.flat())].filter((href) => !seen.has(href))
  }
}

/** Whether a cache is one that an older version of this app left behind. Other
 *  sites can share this address and its caches: all GitHub Pages of one account
 *  do. Theirs are not ours to delete.
 *  @param {string} name */
function isOld(name) {
  return name.startsWith('redeckr-') && !OURS.has(name)
}

worker.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await cacheShell(await caches.open(APP_CACHE))
  })())
})

worker.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(isOld).map((name) => caches.delete(name)))
    await worker.clients.claim()
  })())
})

/** Cache-first, and once stored never fetched again.
 *  @param {FetchEvent} event @param {string} cacheName */
async function fromCacheFirst(event, cacheName) {
  const { request } = event
  const cache = await caches.open(cacheName)
  const hit = await cache.match(request)
  if (hit !== undefined) return hit
  const response = await fetch(request)
  // Some hosts answer a missing file with their front page. Keeping that would
  // leave the file missing here after it had been put in place.
  const isPage = response.headers.get('content-type')?.startsWith('text/html') === true
  // The page gets the file whether or not it can be kept. A full disk or a
  // private window has no room for the engine, and it is asked for again then.
  if (response.ok && !isPage) event.waitUntil(cache.put(request, response.clone()).catch(() => {}))
  return response
}

/** Fresh when there is a network, cached when there is not. The page itself is
 *  found under its address without a query; anything else that misses must fail
 *  honestly. The search covers every cache, because a new version waiting its turn has already stored
 *  files that a page it does not control yet may ask for.
 *  @param {Request} request @param {string} cacheName */
async function fromNetworkFirst(request, cacheName) {
  const cache = await caches.open(cacheName)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
    return response
  } catch (error) {
    const hit = await caches.match(request)
      ?? (isPage(request) ? await caches.match(HOME) : undefined)
    if (hit !== undefined) return hit
    throw error
  }
}

/** @param {Request} request */
function isPage(request) {
  const { origin, pathname } = new URL(request.url)
  return request.mode === 'navigate' && [HOME, `${HOME}index.html`].includes(origin + pathname)
}

/** The same answer, with the two headers that let the page use threads.
 *  @param {Response} response */
function isolating(response) {
  if (response.body === null) return response
  const headers = new Headers(response.headers)
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

worker.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== worker.location.origin) return

  const cacheName = onDemandCache(url)
  const answer = cacheName === null ? fromNetworkFirst(request, APP_CACHE) : fromCacheFirst(event, cacheName)
  event.respondWith(answer.then(isolating))
})
