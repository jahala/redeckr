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
 *    /engine/engine.json           the sizes of the pieces; written last, so its
 *                                  presence means the rest
 *  All but the office thread are put there by `node scripts/fetch-engine.mjs`.
 *
 *  LibreOffice runs in a frame of its own that nobody sees. When it runs out of
 *  memory, or a part of it cannot be downloaded, it stops for good and says so
 *  only as an error event in the window it lives in. A frame has its own window,
 *  so every such error is known to be the engine's, and taking the frame away
 *  takes its threads and its memory along. The next file then gets a new one. */

import { claimMemory, raiseLimit } from './memory'

/** Written out in full, because an address in the frame is not relative to this
 *  page. */
const ENGINE = new URL('engine/', location.href).href

/** What engine.json says: which files are cut into pieces, and their sizes. */
type Pieces = Readonly<Record<string, readonly number[]>>

/** Stop with words a person can act on when the engine is not there to start.
 *  The body is read, not just the status, because some hosts answer an unknown
 *  address with a page. */
async function requireEngine(): Promise<Pieces> {
  let response: Response
  try {
    response = await fetch(`${ENGINE}engine.json`)
  } catch (error) {
    throw new Error(NOT_DOWNLOADED, { cause: error })
  }
  const installed: { pieces: Pieces } | null = response.ok ? await response.json().catch(() => null) : null
  if (installed === null) {
    throw new Error('this copy of the app has no office converter yet.'
      + ' Run “node scripts/fetch-engine.mjs” in the project folder, restart the app,'
      + ' then add the file again.')
  }
  return installed.pieces
}

/** Threads need a page that is cross-origin isolated. Where the host does not see
 *  to that, the service worker does, from the second load on (src/ui/offline.ts). */
const NOT_ISOLATED = 'the page has to be loaded once more before it can do this.'
  + ' Export the pages you have, reload the page, and add the file again.'
  + ' If you read this a second time, this browser cannot convert office files.'
const NO_WEBGL = 'the office converter needs WebGL, and this browser has it switched off or does not offer it.'
  + ' Try another browser, or save the file as a PDF in the program it was made with, and add that.'
const NOT_DOWNLOADED = 'the office converter could not be downloaded.'
  + ' Check your connection, then add the file again.'
const NO_MEMORY = 'this device has too little free memory for the office converter.'
  + ' Close other tabs and programs, or save the file as a PDF in the program it was made with, and add that.'
const STOPPED = 'it needs more than the converter can handle in a browser.'
  + ' Open it in the program it was made with, save it as a PDF, and add that.'

const UNREADABLE = 'the converter could not read it. Open it in the program it was made with, save it as a PDF, and add that.'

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
  readonly ZetaHelperMain?: new (threadJs: string, options: object) => ZetaHelper
}

type Engine = {
  readonly helper: ZetaHelper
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

/** The parts of LibreOffice that this app fetches itself. soffice.js would do
 *  it, and it does not always look whether the answer came whole: the engine
 *  then waits for ever. Here a broken download is an error like any other. */
function download(pieces: Pieces, onProgress: Progress) {
  const all = Object.values(pieces).flat().reduce((sum, bytes) => sum + bytes, 0)
  let arrived = 0
  const get = async (name: string): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> => {
    const response = await fetch(`${ENGINE}lowa/${name}`)
    if (!response.ok || response.body === null) throw new Error(`${name} answered ${response.status}`)
    return response.body
  }
  const open = async (name: string): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> => {
    const sizes = pieces[name]
    if (sizes === undefined) return get(name)
    const { readable, writable } = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        arrived += chunk.length
        onProgress(Math.min(arrived, all), all)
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

/** Tell `stop` about every error in the engine's window. Capture, because a
 *  script that cannot be loaded only tells its element.
 *
 *  A promise that nobody handled is not one of them. LibreOffice asks to read
 *  the clipboard when it starts, and Firefox and Safari refuse in that way. */
function hearEveryError(inside: EngineWindow, stop: (cause: unknown) => void): void {
  inside.addEventListener('error', stop, true)
}

async function boot(onProgress: Progress): Promise<Engine> {
  if (!crossOriginIsolated) throw new Error(NOT_ISOLATED)
  if (!await drawsInWorker()) throw new Error(NO_WEBGL)
  const pieces = await requireEngine()
  // What was fetched before comes from the cache, in no time worth reporting.
  // The last piece of the program is the last thing to arrive.
  const last = `${ENGINE}lowa/soffice.wasm.${pieces['soffice.wasm']?.length}`
  const kept = await caches.match(last) !== undefined
  const files = download(pieces, kept ? () => {} : onProgress)
  const { frame, inside } = await openFrame()
  let stop = (_cause: unknown): void => {}
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = (cause) => reject(new Error('the engine stopped', { cause }))
  })
  stopped.catch(() => {}) // It is looked at when somebody waits for an answer.
  hearEveryError(inside, stop)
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
    const data = new Map(await Promise.all(['soffice.data', 'soffice.data.js.metadata'].map(
      async (name) => [name, await files.keep(name)] as const,
    )))
    const { locateFile } = helper.Module
    helper.Module.locateFile = (name, folder) => data.get(name) ?? locateFile(name, folder)
    helper.Module.instantiateWasm = (imports, done) => {
      files.compile(inside.WebAssembly, imports).then(({ instance, module }) => done(instance, module), stop)
      return {} // "The exports come later", in the words of soffice.js.
    }
    const listeners: Engine['listeners'] = new Set()
    const engine: Engine = { helper, listeners, stopped, remove: () => frame.remove() }
    helper.start(() => {
      helper.thrPort.onmessage = (event) => { for (const listener of listeners) listener(event.data) }
    })
    await answer(engine, (message) => message.cmd === 'engine-ready')
    for (const address of data.values()) URL.revokeObjectURL(address)
    return engine
  } catch (error) {
    frame.remove()
    if (error instanceof Error && error.message === NO_MEMORY) throw error
    throw new Error(NOT_DOWNLOADED, { cause: error })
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

/** The engine that is running or starting. Started once, and again after it has
 *  stopped. */
let current: Promise<Engine> | null = null

function engine(onProgress: Progress): Promise<Engine> {
  current ??= boot(onProgress).catch((error: unknown) => {
    current = null
    throw error
  })
  return current
}

let nextJobId = 0

/**
 * Convert one office document to PDF inside the tab. `name` matters: its
 * extension is what LibreOffice's type detection uses to choose an import
 * filter, so the file keeps its extension on the way into the engine's
 * filesystem. `onProgress` hears of the engine's own download, when there is one.
 */
export async function convertWithEngine(
  bytes: Uint8Array,
  name: string,
  onProgress: Progress,
): Promise<Uint8Array> {
  const running = await engine(onProgress)
  const { FS, thrPort } = running.helper
  nextJobId += 1
  const id = nextJobId
  const dot = name.lastIndexOf('.')
  const from = `/tmp/in-${id}${dot === -1 ? '' : name.slice(dot)}`
  const to = `/tmp/out-${id}.pdf`

  let result: ThreadMessage
  try {
    FS.writeFile(from, bytes)
    const reply = answer(running, (message) => message.cmd !== 'engine-ready' && message.id === id)
    thrPort.postMessage({ cmd: 'convert', id, from, to })
    result = await reply
  } catch (error) {
    running.remove()
    current = null
    throw new Error(STOPPED, { cause: error })
  }
  FS.unlink(from)
  if (result.cmd === 'convert-failed') throw new Error(UNREADABLE, { cause: result.message })
  // A copy, because the frame has a Uint8Array of its own that pdf-lib does not
  // take for one.
  const pdf = new Uint8Array(FS.readFile(to))
  FS.unlink(to)
  return pdf
}
