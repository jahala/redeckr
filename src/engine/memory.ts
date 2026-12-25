/** How much memory LibreOffice gets.
 *
 *  The engine is built for exactly 1 GB. That number stands in soffice.wasm as
 *  the size of the memory it wants to be given, and a deck of about 25 phone
 *  photos needs more. Nothing in the program depends on it, so the upper limit
 *  is raised while the file is on its way to the compiler. The file itself, on
 *  the server and in the cache, stays the one that its publisher made. */

const PAGE = 65_536
const BUILT_FOR = 1024 ** 3 / PAGE
/** Above 2 GB an address no longer fits the way the engine was compiled. */
const RAISED_TO = 2 * BUILT_FOR

/** The memory import: its name, then "shared, with a limit", least and most.
 *  Both numbers are LEB128: seven bits to a byte, lowest first. */
const IMPORT = new TextEncoder().encode('\x03env\x06memory\x02\x03')
const AS_BUILT = [...IMPORT, 0x80, 0x80, 0x01, 0x80, 0x80, 0x01]
const RAISED = [...IMPORT, 0x80, 0x80, 0x01, 0x80, 0x80, 0x02]
/** The import stands near the start of the file: at 15 KB in the pinned build. */
const LOOK_IN = 65_536

/** The most memory this device will give, of the two sizes the engine can use,
 *  or null when it gives neither. A phone or a small computer may refuse the
 *  larger one. */
export function claimMemory(wasm: typeof WebAssembly): WebAssembly.Memory | null {
  for (const pages of [RAISED_TO, BUILT_FOR]) {
    try {
      return new wasm.Memory({ initial: pages, maximum: pages, shared: true })
    } catch {
      // Refused. The next size is smaller.
    }
  }
  return null
}

/** The same bytes, with the engine's upper limit raised on their way through. */
export function raiseLimit(): TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>> {
  let start: Uint8Array<ArrayBuffer> | null = new Uint8Array(0)
  const patched = (bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> => {
    const at = bytes.findIndex((_, index) => AS_BUILT.every((byte, offset) => bytes[index + offset] === byte))
    if (at === -1) throw new Error('soffice.wasm does not ask for memory the way the pinned build does')
    bytes.set(RAISED, at)
    return bytes
  }
  return new TransformStream({
    transform(chunk, controller) {
      if (start === null) {
        controller.enqueue(chunk)
        return
      }
      const longer = new Uint8Array(start.length + chunk.length)
      longer.set(start)
      longer.set(chunk, start.length)
      start = longer
      if (start.length < LOOK_IN) return
      controller.enqueue(patched(start))
      start = null
    },
    flush(controller) {
      if (start !== null) controller.enqueue(patched(start))
    },
  })
}
