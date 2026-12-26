/** The conversion engine, as the app sees it.
 *
 *  This module is the heavy half: importing it pulls in LibreOffice compiled to
 *  WebAssembly. Nothing in the first-paint graph may reference it — reach it
 *  only through src/engine/lazy.ts, whose dynamic import is what keeps the
 *  engine bytes off the wire until an office file actually arrives.
 *
 *  The engine assets are served same-origin under engine/, beside the page, so the service
 *  worker can cache them and the second visit works with the network off:
 *    /engine/lowa/soffice.*        the LibreOffice WASM build (downloaded), its
 *                                  two large files compressed and in pieces
 *    /engine/zeta/zetaHelper.js    the MIT zetajs wrapper (copied)
 *    /engine/office-thread.js      this app's UNO code, run inside the engine
 *    /engine/fonts/                letters that LibreOffice has none of, for the
 *                                  documents that need them (downloaded)
 *    /engine/engine.json           the sizes of the pieces and what each font can
 *                                  draw; written last, so its presence means the
 *                                  rest
 *  All but the office thread are put there by `node scripts/fetch-engine.mjs`.
 *
 *  LibreOffice runs in a frame of its own that nobody sees. When it runs out of
 *  memory, or a part of it cannot be downloaded, it stops for good and says so
 *  only as an error event in the window it lives in. A frame has its own window,
 *  so every such error is known to be the engine's, and taking the frame away
 *  takes its threads and its memory along. The next file then gets a new one.
 *
 *  LibreOffice looks for fonts once, when it starts. So a document that needs
 *  other fonts than the one before it gets a new LibreOffice too. */

import { fontsFor, writingIn, type Choice, type Font, type Ranges } from '../core/letters'
import { claimMemory, raiseLimit } from './memory'

/** Written out in full, because an address in the frame is not relative to this
 *  page. */
const ENGINE = new URL('engine/', location.href).href

type Pieces = Readonly<Record<string, readonly number[]>>

/** What engine.json says. */
type Installed = {
  /** Which files are cut into pieces, and their sizes. */
  readonly pieces: Pieces
  /** What LibreOffice can draw by itself. */
  readonly covers: Ranges
  readonly fonts: readonly Font[]
}

/** Stop with words a person can act on when the engine is not there to start.
 *  The body is read, not just the status, because some hosts answer an unknown
 *  address with a page. */
async function requireEngine(): Promise<Installed> {
  let response: Response
  try {
    response = await fetch(`${ENGINE}engine.json`)
  } catch (error) {
    throw new Error(NOT_DOWNLOADED, { cause: error })
  }
  const installed: Installed | null = response.ok ? await response.json().catch(() => null) : null
  if (installed === null) {
    throw new Error('this copy of the app has no office converter yet.'
      + ' Run “node scripts/fetch-engine.mjs” in the project folder, restart the app,'
      + ' then add the file again.')
  }
  return installed
}

/** Threads need a page that is cross-origin isolated. Where the host does not see
 *  to that, the service worker does, from the second load on (src/ui/offline.ts). */
const NOT_ISOLATED = 'the page has to be loaded once more before it can do this.'
  + ' Export the pages you have, reload the page, and add the file again.'
  + ' If you read this a second time, this browser cannot convert office files.'
/** What a person can do without this app. */
const ELSEWHERE = ' Open it in the program it was made with, save it as a PDF, and add that.'
const OR_ELSEWHERE = ', or save the file as a PDF in the program it was made with, and add that.'
const NO_WEBGL = 'the office converter needs WebGL, and this browser has it switched off or does not offer it.'
  + ` Try another browser${OR_ELSEWHERE}`
const NOT_DOWNLOADED = 'the office converter could not be downloaded.'
  + ' Check your connection, then add the file again.'
const NO_MEMORY = 'this device has too little free memory for the office converter.'
  + ` Close other tabs and programs${OR_ELSEWHERE}`
const STOPPED = `it needs more than the converter can handle in a browser.${ELSEWHERE}`

const NOT_WANTED = 'the office converter was not downloaded.'

const UNREADABLE = `the converter could not read it.${ELSEWHERE}`

/** The office thread answers every job by id; see public/engine/office-thread.js. */
type ThreadMessage =
  | { readonly cmd: 'engine-ready' }
  | { readonly cmd: 'converted'; readonly id: number }
  | { readonly cmd: 'convert-failed'; readonly id: number; readonly message: string }

type ZetaHelper = {
  start(onReady: () => void): void
  readonly Module: {
    onAbort?: (what: unknown) => void
    locateFile: (name: string, folder: string) => string
    wasmMemory?: WebAssembly.Memory
    preRun?: (() => void)[]
    instantiateWasm?: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => object
  }
  readonly thrPort: {
    onmessage: ((event: MessageEvent<ThreadMessage>) => void) | null
    postMessage(message: unknown): void
  }
  readonly FS: {
    writeFile(path: string, data: Uint8Array): void
    readFile(path: string): Uint8Array
    unlink(path: string): void
  }
}

type EngineWindow = Window & {
  readonly WebAssembly: typeof WebAssembly
  readonly structuredClone: typeof structuredClone
  /** The files of LibreOffice, from just before it starts. */
  readonly FS: ZetaHelper['FS'] & { mkdirTree(path: string): void }
  readonly ZetaHelperMain?: new (threadJs: string, options: object) => ZetaHelper
}

type Engine = {
  readonly helper: ZetaHelper
  /** The names of the fonts it was given. */
  readonly fonts: string
  /** Hears every answer of the office thread. */
  readonly listeners: Set<(message: ThreadMessage) => void>
  /** Never resolves. Rejects when the engine has stopped for good. */
  readonly stopped: Promise<never>
  readonly remove: () => void
}

/** Load the frame with zetajs in it. zetajs is loaded by its address and not
 *  bundled, because it finds soffice.js and the office thread beside itself. It
 *  wants a canvas: LibreOffice is a windowed program even when nothing is drawn. */
async function openFrame(): Promise<{ frame: HTMLIFrameElement; inside: EngineWindow }> {
  const frame = document.createElement('iframe')
  frame.className = 'engine-frame'
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.srcdoc = `<!doctype html><canvas id="qtcanvas" style="display: none"></canvas>
    <script type="module">
      import { ZetaHelperMain } from '${ENGINE}zeta/zetaHelper.js'
      window.ZetaHelperMain = ZetaHelperMain
    </script>`
  const loaded = new Promise((resolve) => { frame.addEventListener('load', resolve, { once: true }) })
  document.body.append(frame)
  await loaded
  return { frame, inside: frame.contentWindow as EngineWindow }
}

/** Called with how many bytes of the download have arrived, and of how many. */
export type Progress = (arrived: number, all: number) => void

/** Asked once before the engine is downloaded, with how many bytes that is. */
export type MayDownload = (bytes: number) => Promise<boolean>

/** Whether a worker can draw with WebGL. LibreOffice does so while it starts,
 *  and stops without it. A page may have it where a worker has not. */
async function drawsInWorker(): Promise<boolean> {
  const address = URL.createObjectURL(new Blob([
    "postMessage(typeof OffscreenCanvas === 'function' && new OffscreenCanvas(1, 1).getContext('webgl') !== null)",
  ], { type: 'text/javascript' }))
  const worker = new Worker(address)
  try {
    return await new Promise((resolve) => {
      worker.onmessage = (event: MessageEvent<boolean>) => resolve(event.data)
      worker.onerror = () => resolve(false)
    })
  } finally {
    worker.terminate()
    URL.revokeObjectURL(address)
  }
}

/** What went wrong, in the words of whoever noticed. Errors carry others inside,
 *  and an event of a script that did not load has only the script. */
function reasonOf(what: unknown): string {
  const { cause, message, target } = Object(what) as { cause?: unknown; message?: unknown; target?: { src?: unknown } }
  if (cause !== undefined) return reasonOf(cause)
  if (typeof message === 'string' && message !== '') return message
  return typeof target?.src === 'string' ? `${target.src} did not load` : String(what)
}

/** An error for the person, with the real reason in the console. The person can
 *  do the same about many reasons, and whoever looks for a fault needs the one. */
function failed(message: string, cause: unknown): Error {
  console.warn(`The converter stopped: ${reasonOf(cause)}`)
  return new Error(message, { cause })
}

/** Font files by name. */
type Letters = ReadonlyArray<readonly [name: string, bytes: Uint8Array]>

const namesOf = (fonts: readonly Font[]): string => fonts.map(({ name }) => name).sort().join()

/** The parts of LibreOffice that this app fetches itself. soffice.js would do
 *  it, and it does not always look whether the answer came whole: the engine
 *  then waits for ever. Here a broken download is an error like any other. */
function download(pieces: Pieces, fonts: readonly Font[], onProgress: Progress) {
  const all = [...Object.values(pieces).flat(), ...fonts.map(({ bytes }) => bytes)].reduce((sum, bytes) => sum + bytes, 0)
  let arrived = 0
  const count = (bytes: number): void => {
    arrived += bytes
    onProgress(Math.min(arrived, all), all)
  }
  const ask = async (path: string): Promise<Response & { readonly body: ReadableStream<Uint8Array<ArrayBuffer>> }> => {
    const response = await fetch(`${ENGINE}${path}`)
    if (!response.ok || response.body === null) throw new Error(`${path} answered ${response.status}`)
    return response as Response & { readonly body: ReadableStream<Uint8Array<ArrayBuffer>> }
  }
  const get = async (name: string): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> => (await ask(`lowa/${name}`)).body
  const open = async (name: string): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> => {
    const sizes = pieces[name]
    if (sizes === undefined) return get(name)
    const { readable, writable } = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        count(chunk.length)
        controller.enqueue(chunk)
      },
    })
    const join = async (): Promise<void> => {
      for (const index of sizes.keys()) {
        await (await get(`${name}.${index + 1}`)).pipeTo(writable, { preventClose: true })
      }
      await writable.close()
    }
    // Whoever reads the file hears that a piece did not come.
    join().catch((error: unknown) => writable.abort(error).catch(() => {}))
    return readable.pipeThrough(new DecompressionStream('gzip'))
  }
  return {
    all,
    letters: async (): Promise<Letters> => Promise.all(fonts.map(async ({ name }) => {
      const bytes = new Uint8Array(await (await ask(`fonts/${name}`)).arrayBuffer())
      count(bytes.length)
      return [name, bytes] as const
    })),
    /** The program, compiled while it arrives. */
    async compile(wasm: typeof WebAssembly, imports: WebAssembly.Imports): Promise<WebAssembly.WebAssemblyInstantiatedSource> {
      const body = (await open('soffice.wasm')).pipeThrough(raiseLimit())
      return wasm.instantiateStreaming(new Response(body, { headers: { 'content-type': 'application/wasm' } }), imports)
    },
    /** An address inside this tab for a file that has arrived whole. */
    async keep(name: string): Promise<string> {
      return URL.createObjectURL(await new Response(await open(name)).blob())
    },
  }
}

/** The program, once it has been compiled. Compiling it is most of the work of
 *  starting, and the next LibreOffice in this tab can use the same one. */
let program: WebAssembly.Module | null = null

/** Where LibreOffice looks for fonts. */
const FONTS = '/instdir/share/fonts/truetype'

/** Tell `stop` about every error in the engine's window. Capture, because a
 *  script that cannot be loaded only tells its element.
 *
 *  A promise that nobody handled is not one of them. LibreOffice asks to read
 *  the clipboard when it starts, and Firefox and Safari refuse in that way. */
function hearEveryError(inside: EngineWindow, stop: (cause: unknown) => void): void {
  inside.addEventListener('error', stop, true)
}

/** Keep it from LibreOffice that its window has another size. zetajs says so on
 *  every start, and nobody sees what LibreOffice draws. It has the page wait for
 *  one of its threads then. In WebKit we caught a page that waited for ever,
 *  while a thread waited for the page to give it WebGL. */
function keepItsSize(inside: EngineWindow): void {
  inside.addEventListener('resize', (event) => event.stopImmediatePropagation(), true)
}

/** How long LibreOffice may take to start, in milliseconds, once everything it
 *  needs is there. It takes about four seconds. About one start in a thousand
 *  gets stuck inside LibreOffice, which then never says a word
 *  (tests/oom.spec.ts). So a new one takes its place, with more time in case the
 *  device is only slow. */
const PATIENCE = [30_000, 60_000, 120_000]

/** Start a LibreOffice that has these fonts, in the place of the one before. */
async function boot(
  { pieces }: Installed,
  fonts: readonly Font[],
  mayDownload: MayDownload,
  onProgress: Progress,
): Promise<Engine> {
  // What was fetched before comes from the cache, in no time worth reporting.
  // The last piece of the program is the last thing to arrive. A font by itself
  // is small, and arrives while the page says that it is converting.
  const last = `${ENGINE}lowa/soffice.wasm.${pieces['soffice.wasm']?.length}`
  const kept = program !== null || await caches.match(last) !== undefined
  const files = download(pieces, fonts, kept ? () => {} : onProgress)
  if (!kept && !await mayDownload(files.all)) throw new Error(NOT_WANTED)
  const letters = await files.letters().catch((error: unknown) => { throw failed(NOT_DOWNLOADED, error) })
  // Two would need twice the memory.
  current?.remove()
  current = null
  const data = new Map<string, string>()
  try {
    for (const patience of PATIENCE) {
      const engine = await start(files, letters, data, namesOf(fonts), patience)
      if (engine !== null) return engine
    }
  } finally {
    for (const address of data.values()) URL.revokeObjectURL(address)
  }
  throw new Error(STOPPED)
}

/** Start one LibreOffice in a new frame, or answer null when it got stuck. `data`
 *  gets the addresses of its files, for the next one if there has to be one. */
async function start(
  files: ReturnType<typeof download>,
  letters: Letters,
  data: Map<string, string>,
  fonts: string,
  patience: number,
): Promise<Engine | null> {
  const { frame, inside } = await openFrame()
  let stop = (_cause: unknown): void => {}
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = (cause) => reject(new Error('the engine stopped', { cause }))
  })
  stopped.catch(() => {}) // It is looked at when somebody waits for an answer.
  hearEveryError(inside, stop)
  keepItsSize(inside)
  let clock: ReturnType<typeof setTimeout> | undefined
  try {
    if (inside.ZetaHelperMain === undefined) throw new Error('zetaHelper.js did not load')
    const helper = new inside.ZetaHelperMain(`${ENGINE}office-thread.js`, {
      threadJsType: 'module',
      wasmPkg: `url:${ENGINE}lowa/`,
    })
    // Called when LibreOffice gives up, as it does when its memory is full.
    helper.Module.onAbort = stop
    const memory = claimMemory(inside.WebAssembly)
    if (memory === null) throw new Error(NO_MEMORY)
    helper.Module.wasmMemory = memory
    await Promise.all(['soffice.data', 'soffice.data.js.metadata'].map(async (name) => {
      if (!data.has(name)) data.set(name, await files.keep(name))
    }))
    const { locateFile } = helper.Module
    helper.Module.locateFile = (name, folder) => data.get(name) ?? locateFile(name, folder)
    helper.Module.preRun = [() => {
      inside.FS.mkdirTree(FONTS) // LibreOffice's own files come later.
      for (const [name, bytes] of letters) inside.FS.writeFile(`${FONTS}/${name}`, bytes)
    }]
    let gotStuck = (_nothing: null): void => {}
    const stuck = new Promise<null>((resolve) => { gotStuck = resolve })
    helper.Module.instantiateWasm = (imports, done) => {
      // Each window has its own kind of module, and LibreOffice takes only its own.
      const compiled = program === null ? null : inside.structuredClone(program)
      const ready = compiled === null
        ? files.compile(inside.WebAssembly, imports)
        : inside.WebAssembly.instantiate(compiled, imports).then((instance) => ({ instance, module: compiled }))
      ready.then(({ instance, module }) => {
        program = module
        clock = setTimeout(gotStuck, patience, null)
        done(instance, module)
      }).catch(stop)
      return {} // "The exports come later", in the words of soffice.js.
    }
    const listeners: Engine['listeners'] = new Set()
    const engine: Engine = { helper, fonts, listeners, stopped, remove: () => frame.remove() }
    helper.start(() => {
      helper.thrPort.onmessage = (event) => { for (const listener of listeners) listener(event.data) }
    })
    if (await Promise.race([answer(engine, (message) => message.cmd === 'engine-ready'), stuck]) !== null) return engine
    frame.remove()
    return null
  } catch (error) {
    frame.remove()
    if (error instanceof Error && error.message === NO_MEMORY) throw error
    throw failed(NOT_DOWNLOADED, error)
  } finally {
    clearTimeout(clock)
  }
}

/** The next answer from the office thread that `isMine`, or a rejection when the
 *  engine stops before it comes. */
async function answer(engine: Engine, isMine: (message: ThreadMessage) => boolean): Promise<ThreadMessage> {
  let listener = (_message: ThreadMessage): void => {}
  const heard = new Promise<ThreadMessage>((resolve) => {
    listener = (message) => { if (isMine(message)) resolve(message) }
    engine.listeners.add(listener)
  })
  try {
    return await Promise.race([heard, engine.stopped])
  } finally {
    engine.listeners.delete(listener)
  }
}

/** The engine that is running. The page reads one file at a time, so nothing is
 *  ever converted while another one starts. */
let current: Engine | null = null

/** What engine.json said, once there was one. */
let installed: Installed | null = null

/** Everything that has to be true before it makes sense to fetch the engine. */
async function look(): Promise<Installed> {
  if (!crossOriginIsolated) throw new Error(NOT_ISOLATED)
  if (!await drawsInWorker()) throw new Error(NO_WEBGL)
  return requireEngine()
}

let nextJobId = 0

/** Have LibreOffice open a document, draw some of it in fonts of ours, and store
 *  it, as a PDF, as an OpenDocument file, or as both. `extension` matters:
 *  LibreOffice's type detection uses it to choose an import filter. */
async function store<Kind extends 'pdf' | 'open'>(
  engine: Engine,
  bytes: Uint8Array,
  extension: string,
  kinds: readonly Kind[],
  choices: readonly Choice[] = [],
): Promise<Record<Kind, Uint8Array>> {
  const { FS, thrPort } = engine.helper
  nextJobId += 1
  const id = nextJobId
  const from = `/tmp/in-${id}${extension}`
  const paths = kinds.map((kind) => [kind, `/tmp/out-${id}.${kind}`] as const)

  let result: ThreadMessage
  try {
    FS.writeFile(from, bytes)
    const reply = answer(engine, (message) => message.cmd !== 'engine-ready' && message.id === id)
    const fonts = choices.map(({ font: { family }, ...choice }) => ({ family, ...choice }))
    thrPort.postMessage({ cmd: 'convert', id, from, fonts, ...Object.fromEntries(paths) })
    result = await reply
  } catch (error) {
    engine.remove()
    current = null
    throw failed(STOPPED, error)
  }
  FS.unlink(from)
  if (result.cmd === 'convert-failed') throw new Error(UNREADABLE, { cause: result.message })
  return Object.fromEntries(paths.map(([kind, path]) => {
    // A copy, because the frame has a Uint8Array of its own that pdf-lib does not
    // take for one.
    const stored = new Uint8Array(FS.readFile(path))
    FS.unlink(path)
    return [kind, stored]
  })) as Record<Kind, Uint8Array>
}

/**
 * Convert one office document to PDF inside the tab, with the fonts that it
 * needs and no others, so that a file always comes out the same, whatever was
 * converted before it. When the engine has to be downloaded, `mayDownload` is
 * asked first, and `onProgress` hears how far it has come.
 */
export async function convertWithEngine(
  bytes: Uint8Array,
  name: string,
  mayDownload: MayDownload,
  onProgress: Progress,
): Promise<Uint8Array> {
  installed ??= await look()
  const { covers, fonts } = installed
  const having = async (wanted: readonly Font[]): Promise<Engine> => {
    if (current?.fonts !== namesOf(wanted)) current = await boot(installed as Installed, wanted, mayDownload, onProgress)
    return current as Engine
  }
  const dot = name.lastIndexOf('.')
  const extension = dot === -1 ? '' : name.slice(dot)

  let writing = await writingIn(bytes)
  let early: Uint8Array | null = null
  if (writing === null) {
    // This app cannot read the older formats, and LibreOffice can. It stores the
    // PDF in the same go, because most documents need no other font.
    const engine = current ?? await having([])
    const { pdf, open } = await store(engine, bytes, extension, ['pdf', 'open'])
    writing = await writingIn(open)
    if (writing === null) throw new Error(UNREADABLE)
    if (engine.fonts === '') early = pdf
  }
  const choices = fontsFor(writing, covers, fonts)
  if (choices.length === 0 && early !== null) return early
  const engine = await having(choices.map(({ font }) => font))
  return (await store(engine, bytes, extension, ['pdf'], choices)).pdf
}
