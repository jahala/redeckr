/** The built app, served the way it deploys: the ground the browser tests
 *  stand on.
 *
 *  The claims are about a *shipped* build, so none can be measured against a
 *  dev server: only a build has the chunk boundaries that decide what arrives
 *  on first paint. Each spec file builds the app with the same configuration as
 *  `npm run build`, holds the result in memory, serves it on a free port, and
 *  drives it in Chromium. Nothing is written to disk, so a run that is killed
 *  leaves nothing behind and two runs cannot meet. */
import { readFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Plugin } from 'vite'
import type { Browser, BrowserContext, BrowserType, Page, Worker } from 'playwright'
import { chromium } from 'playwright'
import { listen, type Root, type ServedFile } from '../scripts/static-server.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

/** The files of a build, by the address they are served under. */
export type BuiltApp = ReadonlyMap<string, Uint8Array>

/** `plugins` lets a test make a build that differs from the real one. `count` is
 *  what VITE_COUNT is set to, as for the public site (docs/engineering.md). */
export async function buildApp(plugins: Plugin[] = [], count = ''): Promise<BuiltApp> {
  process.env.VITE_COUNT = count
  const result = await build({ root, plugins, logLevel: 'warn', build: { write: false } })
  if (!('output' in result)) throw new Error('expected one build')
  return new Map(result.output.map((file) => [
    `/${file.fileName}`,
    Buffer.from(file.type === 'chunk' ? file.code : file.source),
  ]))
}

export interface ServedApp {
  readonly browser: Browser
  readonly server: Server
  readonly origin: string
  /** Every file handed out since the last `forget()`, in order. */
  served(): readonly ServedFile[]
  /** Total bytes handed out since the last `forget()`. */
  bytes(): number
  /** Start a fresh accounting window: what did *this* step cost? */
  forget(): void
  /** Put another build on the same address, as a deployment does. */
  deploy(next: BuiltApp): void
  /** Put the engine beside the app, as scripts/fetch-engine.mjs does. */
  addEngine(): void
  /** Take the origin off the air, open connections and all. What is cached is
   *  then the only thing left. */
  goDark(): Promise<void>
  /** Close the browser and the server. */
  stop(): Promise<void>
}

/** Build the app, serve it and launch a browser.
 *
 *  `engine` says whether the conversion engine is part of what is served. The
 *  engine is 83 MB that a fresh clone does not have. Without it the app is
 *  served as such a clone would serve it, even when the engine is on disk.
 *  `pages` makes the server behave like GitHub Pages. `headless: false` opens the
 *  browser on a screen. `count` is where visits are counted; without it the build
 *  counts none. */
export async function startApp(
  { engine, pages = false, type = chromium, headless = true, count }:
  { engine: boolean; pages?: boolean; type?: BrowserType; headless?: boolean; count?: string },
): Promise<ServedApp> {
  let log: ServedFile[] = []
  const roots: Root[] = [await buildApp([], count)]
  const addEngine = (): void => { roots.push(join(root, 'public')) }
  if (engine) addEngine()
  const { server, origin } = await listen(
    roots,
    (file) => log.push(file),
    pages ? { folder: '/redeckr/', isolated: false } : {},
  )
  const browser = await type.launch({ headless })
  const goDark = async (): Promise<void> => {
    if (!server.listening) return
    const closed = new Promise<void>((resolve) => { server.close(() => resolve()) })
    server.closeAllConnections()
    await closed
  }
  return {
    browser,
    server,
    origin,
    served: () => log,
    bytes: () => log.reduce((total, file) => total + file.bytes, 0),
    forget: () => { log = [] },
    deploy: (next) => { roots[0] = next },
    addEngine,
    goDark,
    stop: async () => {
      await browser.close()
      await goDark()
    },
  }
}

export interface DroppedFile {
  readonly name: string
  readonly mimeType: string
  readonly buffer: Buffer
}

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
}

/** Bytes in hand, shaped the way the file input takes them. The extension is
 *  what names the type — the same thing a real file manager hands the input,
 *  and what tells the app, and the engine behind it, what the file is. */
export function droppedFile(name: string, bytes: Uint8Array): DroppedFile {
  const extension = name.slice(name.lastIndexOf('.') + 1)
  const mimeType = MIME_BY_EXTENSION[extension]
  if (mimeType === undefined) throw new Error(`no mime type known for ${name}`)
  return { name, mimeType, buffer: Buffer.from(bytes) }
}

/** A file from tests/corpus/, shaped the way the file input takes it. */
export async function corpusFile(name: string): Promise<DroppedFile> {
  return droppedFile(name, await readFile(join(root, 'tests', 'corpus', name)))
}

/** Hand files to the app through its own file input and wait until it has
 *  finished with them, whatever the outcome. The app marks the body with its
 *  phase before the input's change event returns, so "no longer loading" is its
 *  own statement that it is done. Nothing about the result is assumed: a test
 *  that waited for the page count it hopes for would report a wrong count as a
 *  timeout, which says nothing about what went wrong. An app that never finishes
 *  is stopped here, before the time of the test is up, so that the report says at
 *  which file it hung. */
export async function addFiles(page: Page, files: readonly DroppedFile[]): Promise<void> {
  await page.setInputFiles('#file-input', [...files])
  await settled(page)
}

/** Wait until the app is neither reading files nor exporting. When it asks
 *  whether it may download the converter, the answer is yes. */
export async function settled(page: Page): Promise<void> {
  const still = async (): Promise<string | undefined> => {
    await page.waitForFunction(
      () => !['loading', 'exporting'].includes(document.body.dataset.phase ?? ''),
      null,
      { timeout: 150_000 },
    ).catch(async (error: unknown) => {
      // Where it stands says which step never ended.
      const stands = await page.evaluate(() => [
        document.body.dataset.phase,
        document.getElementById('busy')?.textContent.replace(/\s+/g, ' ').trim(),
        `${document.querySelectorAll('.engine-frame').length} engine frames`,
        ...performance.getEntriesByType('resource').slice(-3).map(({ name }) => new URL(name).pathname),
      ].join(', '))
      throw new Error(`the app is still busy: ${stands}`, { cause: error })
    })
    return page.evaluate(() => document.body.dataset.phase)
  }
  if (await still() !== 'asking') return
  await page.click('#ask-yes')
  await still()
}

/** The reasons the app gives for refusing a file — empty when it refused none. */
export async function refusals(page: Page): Promise<string[]> {
  return page.$$eval('#errors li', (items) => items.map((item) => item.textContent ?? ''))
}

/** Load the app in a page already in hand: the caller may want to watch its
 *  traffic from the very first request. */
export async function visitApp(page: Page, origin: string): Promise<void> {
  page.on('pageerror', (error) => console.error(`page error: ${error.message}`))
  page.on('console', (message) => { if (message.text().startsWith('The converter stopped')) console.error(message.text()) })
  await page.goto(`${origin}/`, { waitUntil: 'load' })
  // The app's first render writes the phase, so it is the app saying it runs.
  await page.waitForFunction(() => document.body.dataset.phase !== undefined)
}

/** Open the app in a fresh page and wait until it is ready for a file.
 *  `before` runs in the page, and in every frame of it, ahead of the app. */
export async function openApp(context: BrowserContext, origin: string, before?: () => void): Promise<Page> {
  const page = await context.newPage()
  if (before !== undefined) await page.addInitScript(before)
  await visitApp(page, origin)
  return page
}

/** Wait until the service worker answers for this page. It has then finished
 *  its own caching, and everything after this survives the network going away. */
export async function underServiceWorker(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 })
}

/** The service worker of the version that was just deployed, once it is ready to
 *  take over from the one that this page runs under. */
export async function nextVersion(page: Page): Promise<Worker> {
  const next = page.context().waitForEvent('serviceworker')
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    const installed = new Promise<void>((resolve) => {
      registration?.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') resolve() })
      })
    })
    await registration?.update()
    await installed
  })
  return next
}

/** Close the last page of the old version, and wait for the next one to be in
 *  charge. It says it is activated once it has cleaned up. */
export async function takeOver(last: Page, next: Worker): Promise<void> {
  await last.close()
  await next.evaluate(async () => {
    const { serviceWorker } = globalThis as unknown as { serviceWorker: ServiceWorker }
    await new Promise<void>((resolve) => {
      const check = (): void => { if (serviceWorker.state === 'activated') resolve() }
      serviceWorker.addEventListener('statechange', check)
      check()
    })
  })
}

/** The pack the app builds, taken the way a user takes it: the export button,
 *  the browser's own download. Nothing here reaches inside the app — the bytes
 *  asserted on are the bytes that would land in someone's Downloads folder. */
export async function exportedPdf(page: Page): Promise<Uint8Array> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#export'),
  ])
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  return new Uint8Array(Buffer.concat(chunks))
}

export function isEngineAsset(file: ServedFile): boolean {
  return file.path.startsWith('/engine/')
}

/** How many page tiles the stream is showing right now. */
export async function tileCount(page: Page): Promise<number> {
  return page.$$eval('#page-grid .tile', (tiles) => tiles.length)
}
