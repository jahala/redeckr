import { isLockedOffice, officeFormatOf, type OfficeConverter } from './office'
import { openPdf } from './open-pdf'
import { pdfLib } from './pdf-lib'
import { isWholePng } from './png'
import type { Loaded, Source, SourceKind } from './types'

let nextSourceId = 0

function newSourceId(): string {
  nextSourceId += 1
  return `src-${nextSourceId}`
}

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  return prefix.every((byte, index) => bytes[index] === byte)
}

/** The bytes as letters, one for each. */
const asText = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes)

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_MAGIC = [0xff, 0xd8, 0xff]
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46] // %PDF
const ZIP_MAGIC = [0x50, 0x4b] // PK

/** What the bytes claim to be, from their magic number alone. */
export function sniffKind(bytes: Uint8Array): SourceKind | null {
  if (startsWith(bytes, PDF_MAGIC)) return 'pdf'
  if (startsWith(bytes, PNG_MAGIC)) return 'png'
  if (startsWith(bytes, JPEG_MAGIC)) return 'jpeg'
  return null
}

/** Whether a PDF begins after something else, such as the lines a mail or web
 *  server put before it. Readers look for the beginning in the first 1024 bytes.
 *  A zip file may well hold a PDF there, and is not one. */
function beginsLate(bytes: Uint8Array): boolean {
  if (startsWith(bytes, ZIP_MAGIC)) return false
  return asText(bytes.subarray(0, 1024)).includes('%PDF-')
}

/** The kind of image these bytes are, when it is one the app cannot read. */
function unreadableImage(bytes: Uint8Array): string | null {
  const start = asText(bytes.subarray(0, 12))
  if (/^.{4}ftyp(?:hei[cxms]|hev[cxms]|mif1|msf1)/s.test(start)) return 'HEIC'
  if (/^.{4}ftypavi[fs]/s.test(start)) return 'AVIF'
  if (/^RIFF.{4}WEBP/s.test(start)) return 'WebP'
  if (/^GIF8[79]a/.test(start)) return 'GIF'
  if (start.startsWith('II*\0') || start.startsWith('MM\0*')) return 'TIFF'
  return null
}

function rejected(file: string, reason: string): Loaded<Source> {
  return { ok: false, error: { file, reason } }
}

function passwordProtected(file: string): Loaded<Source> {
  return rejected(file, 'has a password. Unlock it first, then add it again.')
}

/** Whether a PDF that would not open is encrypted. It then names an encryption
 *  dictionary, as "/Encrypt 12 0 R", in its trailer. That is at the end of most
 *  files and near the front of one laid out for the web, so all of it is
 *  searched. The bytes are looked at because pdf-lib's strict parser fails on
 *  encrypted files in ways that do not say so. */
function looksEncrypted(bytes: Uint8Array): boolean {
  const marker = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74] // "/Encrypt"
  for (let at = bytes.indexOf(0x2f); at !== -1; at = bytes.indexOf(0x2f, at + 1)) {
    if (!marker.every((byte, index) => bytes[at + index] === byte)) continue
    const after = asText(bytes.subarray(at + marker.length, at + marker.length + 24))
    if (/^\s*(?:\d+\s+\d+\s+R|<<)/.test(after)) return true
  }
  return false
}

/** Turn an encrypted PDF into a plain one, or answer null when that takes a
 *  password. Many files are encrypted and open for anyone: the encryption only
 *  carries a request not to change them. Rejection is a thrown Error with words
 *  a person can act on. */
export type Unlocker = (bytes: Uint8Array) => Promise<Uint8Array | null>

/** Strict parse: a damaged object means the file is rejected here, not
 *  silently salvaged into a pack that may not open elsewhere. Counting pages is
 *  part of it, because a file can parse and still be missing its page tree. */
async function countPages(bytes: Uint8Array): Promise<number | null> {
  const lib = await pdfLib()
  try {
    return (await openPdf(lib, bytes)).getPageCount()
  } catch {
    return null
  }
}

async function loadPdf(original: Uint8Array, name: string, unlock?: Unlocker): Promise<Loaded<Source>> {
  let bytes = original
  let pageCount = await countPages(bytes)
  if (pageCount === null && looksEncrypted(bytes)) {
    let plain: Uint8Array | null
    try {
      plain = await unlock?.(bytes) ?? null
    } catch (error) {
      return rejected(name, `is protected, and ${error instanceof Error ? error.message : String(error)}`)
    }
    if (plain === null) {
      return passwordProtected(name)
    }
    bytes = plain
    pageCount = await countPages(bytes)
  }
  if (pageCount === null) {
    return rejected(name, 'could not be read as a PDF. It seems to be damaged.')
  }
  if (pageCount === 0) {
    return rejected(name, 'has no pages.')
  }
  return {
    ok: true,
    value: { id: newSourceId(), name, kind: 'pdf', bytes, pageCount },
  }
}

async function loadImage(
  bytes: Uint8Array,
  name: string,
  kind: 'jpeg' | 'png',
): Promise<Loaded<Source>> {
  // This reads the image as the export will, so a broken one is refused here
  // instead of failing at export time.
  try {
    if (kind === 'jpeg' || !await isWholePng(bytes)) {
      const { PDFDocument } = await pdfLib()
      const probe = await PDFDocument.create()
      if (kind === 'jpeg') await probe.embedJpg(bytes)
      else await probe.embedPng(bytes)
    }
  } catch {
    const label = kind === 'jpeg' ? 'JPEG' : 'PNG'
    return rejected(name, `could not be read as a ${label}. It seems to be damaged.`)
  }
  return {
    ok: true,
    value: { id: newSourceId(), name, kind, bytes, pageCount: 1 },
  }
}

/** Turn raw file bytes into a Source, or a refusal the user can read.
 *  Never throws — a bad file is a value, not an exception.
 *
 *  `tools` holds the two heavy programs, passed in so that this module never
 *  imports them: one converts office files and one opens protected PDFs. The
 *  page passes the lazy ones; without them such files are refused. */
export async function loadSource(
  bytes: Uint8Array,
  name: string,
  { convert, unlock }: { readonly convert?: OfficeConverter; readonly unlock?: Unlocker } = {},
): Promise<Loaded<Source>> {
  if (bytes.length === 0) {
    return rejected(name, 'is empty, so there is nothing to add.')
  }
  const kind = sniffKind(bytes)
  if (kind !== null) {
    return kind === 'pdf' ? loadPdf(bytes, name, unlock) : loadImage(bytes, name, kind)
  }

  const office = officeFormatOf(bytes, name)
  if (office !== null) {
    if (convert === undefined) {
      return rejected(name, `is a ${office.label}, and the converter is not available here.`)
    }
    // A spreadsheet is the one family with no pages of its own: what the
    // engine prints depends entirely on a page setup nobody may ever have
    // looked at. The paper decision is made here, before the engine takes the
    // file at its word.
    // Fetched when the first spreadsheet comes, so that others do not wait for it.
    const forEngine = office.family === 'spreadsheet'
      ? (await (await import('./spreadsheet')).fitSpreadsheetToPaper(bytes)).bytes
      : bytes
    let pdf: Uint8Array
    try {
      pdf = await convert(forEngine, name)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      return rejected(name, `could not be converted, because ${detail}`)
    }
    // The converted PDF goes through the same strict parse as any other PDF:
    // an engine that returns something unreadable is refused, not trusted.
    return loadPdf(pdf, name)
  }

  if (beginsLate(bytes)) return loadPdf(bytes, name, unlock)
  if (isLockedOffice(bytes, name)) return passwordProtected(name)
  const image = unreadableImage(bytes)
  if (image !== null) {
    return rejected(name, `is a ${image} image, which this app cannot read. Save it as a JPEG or PNG first.`)
  }
  return rejected(name, 'is a kind of file this app cannot read. Save it as a PDF, and add that.')
}
