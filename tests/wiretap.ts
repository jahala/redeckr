/** Everything that leaves the browser, recorded outside the browser.
 *
 *  A page, its workers, its service worker and the engine's threads each have
 *  their own way to the network, and a recorder inside the browser sees only the
 *  ways it knows. So the two ends are watched instead:
 *
 *    · the app's own server, which receives every request to the app's address,
 *      whoever in the browser sent it;
 *    · a proxy that receives everything meant for any other address, and refuses
 *      it.
 *
 *  What was sent is then searched for the files themselves. Each message is
 *  unwrapped (percent-escapes resolved, base64 and hex decoded) and asked
 *  whether any run of its bytes appears in a file the person dropped. Asking in
 *  that direction catches a leak wherever in the file it starts; hunting for a
 *  few chosen fragments would miss most of them.
 *
 *  Not watched: DNS lookups and WebRTC, which use neither road. */
import { createServer, type IncomingMessage } from 'node:http'
import type { BrowserContext } from 'playwright'
import type { DroppedFile, ServedApp } from './app-harness'

/** One message on its way out. */
interface Sent {
  /** Method and address, for a failure a person can read. */
  readonly what: string
  readonly method: string
  readonly url: string
  readonly headers: string
  readonly body: Buffer[]
}

export interface Wiretap {
  /** A browser context whose every message is recorded. */
  readonly context: BrowserContext
  /** How many messages reached the app's own server. */
  received(): number
  /** Attempts to reach any other address. */
  elsewhere(): string[]
  /** What the messages to other addresses said, as far as they were readable. */
  said(): string[]
  /** Messages to the app's server that could carry something: a method other
   *  than GET or HEAD, a body, or a socket being opened. */
  uploads(): string[]
  /** Messages carrying bytes of these files, or this text. */
  carrying(files: readonly DroppedFile[], text: string): string[]
  close(): Promise<void>
}

/** A run long enough that two files do not share one by chance, and short
 *  enough that a leaked fragment is still caught. */
const RUN_BYTES = 24

/** Tokens big enough to be worth decoding. Shorter runs are asset names. */
const BASE64_TOKEN = /[A-Za-z0-9+/_-]{32,}={0,2}/g
const HEX_TOKEN = /[0-9a-fA-F]{48,}/g

/** Everything a message could be carrying, with the wrapping taken off. */
function payloadsOf(message: Sent): Buffer[] {
  const literal = Buffer.concat([Buffer.from(`${message.url}\n${message.headers}\n`, 'utf8'), ...message.body])
  const payloads = [literal]
  try {
    payloads.push(Buffer.from(decodeURIComponent(message.url), 'binary'))
  } catch {
    // Not valid percent-encoding: the literal form above still counts.
  }
  const text = literal.toString('latin1')
  // A token may begin with letters that are not part of what was encoded, so it
  // is read from each of the four places a base64 group can start.
  for (const [token] of text.matchAll(BASE64_TOKEN)) {
    for (let start = 0; start < 4; start += 1) payloads.push(Buffer.from(token.slice(start), 'base64'))
  }
  for (const [token] of text.matchAll(HEX_TOKEN)) payloads.push(Buffer.from(token, 'hex'))
  return payloads
}

/** Does this payload hold a piece of the file? Non-overlapping windows are
 *  enough: 47 leaked bytes in a row contain a whole window wherever they start.
 *  A window of one repeated byte is padding and says nothing. */
function holdsPieceOf(payload: Buffer, file: DroppedFile): boolean {
  for (let at = 0; at + RUN_BYTES <= payload.length; at += RUN_BYTES) {
    const run = payload.subarray(at, at + RUN_BYTES)
    if (run.some((byte) => byte !== run[0]) && file.buffer.includes(run)) return true
  }
  return false
}

export async function wiretap(app: ServedApp): Promise<Wiretap> {
  const own: Sent[] = []
  const others: Sent[] = []

  const record = (list: Sent[], request: IncomingMessage, method = request.method ?? ''): void => {
    const url = request.url ?? ''
    const body: Buffer[] = []
    request.on('data', (chunk: Buffer) => body.push(chunk))
    list.push({ what: `${method} ${url.slice(0, 120)}`, method, url, headers: request.rawHeaders.join('\n'), body })
  }
  app.server.on('request', (request: IncomingMessage) => record(own, request))
  app.server.on('upgrade', (request: IncomingMessage, socket) => {
    record(own, request, 'UPGRADE')
    socket.destroy()
  })

  const proxy = createServer((request, response) => {
    record(others, request)
    // Refused when all of it has arrived, so that all of it is on record.
    request.on('end', () => { response.writeHead(403).end() })
  })
  proxy.on('connect', (request, socket) => {
    record(others, request)
    socket.destroy()
  })
  await new Promise<void>((resolve) => { proxy.listen(0, '127.0.0.1', resolve) })
  const address = proxy.address()
  if (address === null || typeof address === 'string') throw new Error('the proxy has no port')

  const context = await app.browser.newContext({
    proxy: { server: `http://127.0.0.1:${address.port}`, bypass: new URL(app.origin).hostname },
  })
  return {
    context,
    received: () => own.length,
    elsewhere: () => others.map((message) => message.what),
    said: () => others.map((message) => Buffer.concat(message.body).toString()),
    uploads: () => own
      .filter((message) => !['GET', 'HEAD'].includes(message.method) || message.body.length > 0)
      .map((message) => message.what),
    carrying: (files, text) => [...own, ...others].flatMap((message) => {
      const payloads = payloadsOf(message)
      const from = files.filter((file) => payloads.some((payload) => holdsPieceOf(payload, file)))
      const found = from.map((file) => `${message.what} carries ${file.name}`)
      return payloads.some((payload) => payload.includes(text)) ? [...found, `${message.what} carries “${text}”`] : found
    }),
    close: async () => {
      await context.close()
      proxy.closeAllConnections()
      await new Promise<void>((resolve) => { proxy.close(() => resolve()) })
    },
  }
}

/** The whole promise in one place: nothing of these files left the tab. */
export function lettersOut(tap: Wiretap, files: readonly DroppedFile[], text: string): Record<string, string[]> {
  return { elsewhere: tap.elsewhere(), uploads: tap.uploads(), carrying: tap.carrying(files, text) }
}
