/** ZIP, only as far as an office package needs it.
 *
 *  Every OOXML file — docx, xlsx, pptx — is a ZIP of XML parts, and reading one
 *  part means opening the archive. This module does that and no more: read the
 *  central directory, inflate a part, put the archive back together with a part
 *  replaced. There is no archive library in the dependency list and none is
 *  wanted; the platform already ships the hard half (deflate) in every browser
 *  and in node.
 *
 *  Entries carry their bytes as they are *stored*, so rewriting one part of a
 *  fifty-megabyte workbook re-compresses that part and copies the rest across
 *  untouched. Nothing here throws: an archive this cannot read comes back as
 *  null, and the caller decides what that means. */

/** One member of an archive, as it sits in the file. */
export type ZipEntry = {
  readonly name: string
  /** 0 stored, 8 deflated — how to read `data`. */
  readonly method: number
  readonly crc: number
  /** The stored bytes: deflated when `method` is 8, the part itself when 0. */
  readonly data: Uint8Array
  /** Length of the part once expanded. */
  readonly size: number
}

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const END_SIGNATURE = 0x06054b50
const END_LENGTH = 22
const STORED = 0
const DEFLATED = 8
/** The marker a ZIP64 archive leaves in the fields this reader would use. */
const OVERFLOW = 0xffff

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  return value >>> 0
})

function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff
  for (const byte of bytes) value = (CRC_TABLE[(value ^ byte) & 0xff] as number) ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

/** The end-of-central-directory record, which the archive ends with — after a
 *  comment of up to 64 KiB, so it has to be searched for backwards. */
function endRecord(view: DataView): number {
  const floor = Math.max(0, view.byteLength - END_LENGTH - 0xffff)
  for (let at = view.byteLength - END_LENGTH; at >= floor; at -= 1) {
    if (view.getUint32(at, true) === END_SIGNATURE) return at
  }
  return -1
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.length
  }
  const joined = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    joined.set(chunk, at)
    at += chunk.length
  }
  return joined
}

/** A one-chunk stream to feed a compression stream. The chunk is copied: a
 *  part read out of an archive is a view onto the whole file, and the stream
 *  types accept only a buffer of its own. */
function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array<ArrayBuffer>> {
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes))
      controller.close()
    },
  })
}

/**
 * Every entry of an archive, in the order the central directory lists them, or
 * null when these bytes are not a ZIP this can read — including the ZIP64
 * shape, which no office package of readable size ever takes.
 */
export async function readZipEntries(bytes: Uint8Array): Promise<readonly ZipEntry[] | null> {
  if (bytes.length < END_LENGTH) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = endRecord(view)
  if (end === -1) return null

  const count = view.getUint16(end + 10, true)
  const directoryStart = view.getUint32(end + 16, true)
  if (count === OVERFLOW || directoryStart === 0xffffffff) return null

  const entries: ZipEntry[] = []
  let at = directoryStart
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL_SIGNATURE) return null
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const compressedSize = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const localAt = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))

    if (localAt + 30 > bytes.length || view.getUint32(localAt, true) !== LOCAL_SIGNATURE) return null
    const dataAt = localAt + 30
      + view.getUint16(localAt + 26, true)
      + view.getUint16(localAt + 28, true)
    if (dataAt + compressedSize > bytes.length) return null

    entries.push({ name, method, crc, size, data: bytes.subarray(dataAt, dataAt + compressedSize) })
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/** The part itself, or null when it is compressed in a way this cannot undo. */
export async function inflate(entry: ZipEntry): Promise<Uint8Array | null> {
  if (entry.method === STORED) return entry.data
  if (entry.method !== DEFLATED) return null
  try {
    return await collect(streamOf(entry.data).pipeThrough(new DecompressionStream('deflate-raw')))
  } catch {
    return null
  }
}

/** An entry holding `data`, compressed — what goes back into the archive. */
export async function deflatedEntry(name: string, data: Uint8Array): Promise<ZipEntry> {
  const deflated = await collect(streamOf(data).pipeThrough(new CompressionStream('deflate-raw')))
  // Storing beats deflating on parts that are already dense or tiny.
  const worthIt = deflated.length < data.length
  return {
    name,
    method: worthIt ? DEFLATED : STORED,
    crc: crc32(data),
    size: data.length,
    data: worthIt ? deflated : data,
  }
}

/** The archive these entries make, in the order given. Timestamps are fixed:
 *  the same parts in must give the same bytes out, so a rewritten package can
 *  be compared with the one it came from. */
export function writeZip(entries: readonly ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const names = entries.map((entry) => encoder.encode(entry.name))
  const localLength = entries.reduce((total, entry, index) =>
    total + 30 + (names[index] as Uint8Array).length + entry.data.length, 0)
  const directoryLength = entries.reduce((total, _, index) =>
    total + 46 + (names[index] as Uint8Array).length, 0)

  const out = new Uint8Array(localLength + directoryLength + END_LENGTH)
  const view = new DataView(out.buffer)
  const offsets: number[] = []
  let at = 0

  entries.forEach((entry, index) => {
    const name = names[index] as Uint8Array
    offsets.push(at)
    view.setUint32(at, LOCAL_SIGNATURE, true)
    view.setUint16(at + 4, 20, true)
    view.setUint16(at + 6, 0, true)
    view.setUint16(at + 8, entry.method, true)
    view.setUint16(at + 10, 0, true)      // 00:00:00 on
    view.setUint16(at + 12, 0x21, true)   // 1980-01-01
    view.setUint32(at + 14, entry.crc, true)
    view.setUint32(at + 18, entry.data.length, true)
    view.setUint32(at + 22, entry.size, true)
    view.setUint16(at + 26, name.length, true)
    view.setUint16(at + 28, 0, true)
    out.set(name, at + 30)
    out.set(entry.data, at + 30 + name.length)
    at += 30 + name.length + entry.data.length
  })

  const directoryAt = at
  entries.forEach((entry, index) => {
    const name = names[index] as Uint8Array
    view.setUint32(at, CENTRAL_SIGNATURE, true)
    view.setUint16(at + 4, 20, true)
    view.setUint16(at + 6, 20, true)
    view.setUint16(at + 8, 0, true)
    view.setUint16(at + 10, entry.method, true)
    view.setUint16(at + 12, 0, true)
    view.setUint16(at + 14, 0x21, true)
    view.setUint32(at + 16, entry.crc, true)
    view.setUint32(at + 20, entry.data.length, true)
    view.setUint32(at + 24, entry.size, true)
    view.setUint16(at + 28, name.length, true)
    view.setUint16(at + 30, 0, true)
    view.setUint16(at + 32, 0, true)
    view.setUint16(at + 34, 0, true)
    view.setUint16(at + 36, 0, true)
    view.setUint32(at + 38, 0, true)
    view.setUint32(at + 42, offsets[index] as number, true)
    out.set(name, at + 46)
    at += 46 + name.length
  })

  view.setUint32(at, END_SIGNATURE, true)
  view.setUint16(at + 4, 0, true)
  view.setUint16(at + 6, 0, true)
  view.setUint16(at + 8, entries.length, true)
  view.setUint16(at + 10, entries.length, true)
  view.setUint32(at + 12, directoryLength, true)
  view.setUint32(at + 16, directoryAt, true)
  view.setUint16(at + 20, 0, true)
  return out
}
