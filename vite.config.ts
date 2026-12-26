import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { deflateSync, inflateSync } from 'node:zlib'
import { minifySync } from 'rolldown/utils'
import { defineConfig, type Plugin } from 'vite'
import { licences } from './scripts/licences-page.mjs'
import enginePin from './scripts/engine-pin.json' with { type: 'json' }

// LibreOffice-WASM runs on pthreads, which need SharedArrayBuffer, which needs
// the page to be cross-origin isolated. These are the same two headers
// scripts/static-server.mjs sends, so dev, the tests and a real deployment all
// agree; without them the engine boots into a blank canvas and never answers.
const CROSS_ORIGIN_ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

/** What is only fetched when something needs it: pdf.js, its worker and what it
 *  reads scans with, which draw thumbnails, qpdf, which opens protected PDFs, and
 *  the font for answers in forms. Named here rather than by path, because what
 *  makes them on-demand is what they are for, not where they happen to live in
 *  node_modules. */
function isOnDemand(name: string): boolean {
  return name === 'preview' || ['pdf.worker', 'openjpeg', 'jbig2', 'qpdf', 'noto-sans', 'NotoSans'].some((start) => name.startsWith(start))
}

/** Which tier a build artifact belongs in — the whole of the rule. */
function tier(name: string | undefined): 'assets' | 'lazy' {
  return isOnDemand(name ?? '') ? 'lazy' : 'assets'
}

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

function versionOf(parts: readonly string[]): string {
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 12)
}

/** Write sw.js into the build, with the version of each tier it caches.
 *
 *  A browser replaces a service worker only when its file changes. Taking the
 *  versions from what was built makes the file change exactly when a tier does,
 *  so nobody has to remember to raise a number. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const page = bundle['index.html']
        if (page?.type !== 'asset') this.error('the build has no index.html to version')
        // Every name but the page's own carries a hash of its content.
        const names = Object.keys(bundle).sort()
        const installed = existsSync(new URL('public/engine/engine.json', import.meta.url)) ? read('public/engine/engine.json') : ''
        const versions = {
          app: versionOf([String(page.source), ...names.filter((name) => !name.startsWith('lazy/'))]),
          lazy: versionOf(names.filter((name) => name.startsWith('lazy/'))),
          // The sizes of the pieces too: those of two builds must not be mixed.
          libreoffice: versionOf([enginePin.version, JSON.stringify(installed === '' ? null : JSON.parse(installed).pieces)]),
          engine: versionOf([
            read('node_modules/zetajs/package.json'),
            read('public/engine/office-thread.js'),
            JSON.stringify(enginePin.fonts),
            installed,
          ]),
        }
        const worker = minifySync('sw.js', `const VERSIONS = ${JSON.stringify(versions)}\n${read('src/sw.js')}`)
        if (worker.errors.length > 0) this.error(worker.errors.map((error) => error.message).join('\n'))
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker.code })
      },
    },
  }
}

/** Leave out the comments and the indentation of the page. Every visitor gets it
 *  twice: once to see, and once for the service worker to keep. */
function leanPage(): Plugin {
  return {
    name: 'lean-page',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: (html) => html.replace(/<!--.*?-->/gs, '').replace(/\n\s+/g, '\n') },
  }
}

/** Leave out what pdf-lib knows of fonts that reDeckr never writes with: their
 *  measurements, and the lists of what is in the two that hold signs. The only
 *  text reDeckr draws is in a form field (src/core/draw-fields.ts), in Helvetica
 *  or in a font of its own. */
function onlyHelvetica(): Plugin {
  return {
    name: 'only-helvetica',
    apply: 'build',
    load: {
      filter: { id: /@pdf-lib\/standard-fonts\/.*\/(?!Helvetica\.)[^/]+\.compressed\.json$/ },
      handler(id) {
        if (!id.endsWith('/all-encodings.compressed.json')) return '""'
        const all: unknown = JSON.parse(inflateSync(Buffer.from(JSON.parse(readFileSync(id, 'utf8')) as string, 'base64')).toString())
        const { win1252 } = all as { readonly win1252: object }
        const kept = JSON.stringify({ symbol: {}, zapfdingbats: {}, win1252 })
        return JSON.stringify(deflateSync(kept, { level: 9 }).toString('base64'))
      },
    },
  }
}

export default defineConfig({
  // One page and no client-side routes: an address with no file behind it is a
  // 404, here as on a static host. Without this the dev and preview servers
  // answer a missing engine file with index.html.
  appType: 'mpa',
  // Every address in the build is relative, so one build works at the root of a
  // site and in a folder of it, as on GitHub Pages.
  base: './',
  plugins: [leanPage(), onlyHelvetica(), licences(), serviceWorker()],
  server: { headers: CROSS_ORIGIN_ISOLATION },
  preview: { headers: CROSS_ORIGIN_ISOLATION },
  build: {
    // Named chunks make the lazy-load contract legible in the output.
    //
    // The output is split by tier, because the service worker has to know what
    // the app cannot do without. /assets/ is the app itself — carried offline
    // from the first load. /lazy/ is what only some visits need: pdf.js, which
    // draws thumbnails and nothing else, and qpdf, which opens protected PDFs.
    // Both are megabytes, and a page without its picture still merges, reorders
    // and exports, so each is fetched at its first use. /engine/ is
    // the conversion engine, on the same terms and far larger; it is copied out
    // of public/ once scripts/fetch-engine.mjs has put it there.
    rolldownOptions: {
      output: {
        manualChunks: (id) => (id.includes('pdfjs-dist') ? 'preview' : undefined),
        chunkFileNames: (chunk) => `${tier(chunk.name)}/[name]-[hash].js`,
        assetFileNames: (asset) => `${tier(asset.names[0])}/[name]-[hash][extname]`,
      },
    },
  },
})
