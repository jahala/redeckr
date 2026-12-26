/** Recognizing office documents, and the seam that turns them into PDFs.
 *
 *  Nothing here knows how the conversion happens. The converter arrives as a
 *  parameter so the core stays free of the engine and its 83 MB: the UI edge passes
 *  the lazy one (src/engine/lazy.ts), a test can pass its own, and code that
 *  only merges PDFs never mentions it at all. */

/** Word processing, spreadsheet, presentation, drawing — what the page count
 *  of the resulting PDF means differs per family, but the load path does not. */
export type OfficeFamily = 'document' | 'spreadsheet' | 'presentation' | 'drawing'

/** The container an office file of this extension must actually be. */
type Container = 'zip' | 'ole' | 'text'

type OfficeFormat = {
  readonly family: OfficeFamily
  readonly container: Container
  /** How to name the format to someone whose file was refused. */
  readonly label: string
}

/** The office formats the app offers to convert. The engine (LibreOffice)
 *  opens all of them; the extension decides which import filter it picks, so
 *  this list is the app's promise, not a guess about the file's insides. */
const OFFICE_FORMATS = new Map<string, OfficeFormat>([
  ['docx', { family: 'document', container: 'zip', label: 'Word document' }],
  ['docm', { family: 'document', container: 'zip', label: 'Word document' }],
  ['odt', { family: 'document', container: 'zip', label: 'OpenDocument text' }],
  ['rtf', { family: 'document', container: 'text', label: 'rich text document' }],
  ['doc', { family: 'document', container: 'ole', label: 'Word 97–2003 document' }],
  ['xlsx', { family: 'spreadsheet', container: 'zip', label: 'Excel workbook' }],
  ['xlsm', { family: 'spreadsheet', container: 'zip', label: 'Excel workbook' }],
  ['ods', { family: 'spreadsheet', container: 'zip', label: 'OpenDocument spreadsheet' }],
  ['xls', { family: 'spreadsheet', container: 'ole', label: 'Excel 97–2003 workbook' }],
  ['pptx', { family: 'presentation', container: 'zip', label: 'PowerPoint presentation' }],
  ['pptm', { family: 'presentation', container: 'zip', label: 'PowerPoint presentation' }],
  ['odp', { family: 'presentation', container: 'zip', label: 'OpenDocument presentation' }],
  ['ppt', { family: 'presentation', container: 'ole', label: 'PowerPoint 97–2003 presentation' }],
  ['odg', { family: 'drawing', container: 'zip', label: 'OpenDocument drawing' }],
])

/** Every extension the app will accept, for the file picker's accept list. */
export const OFFICE_EXTENSIONS: readonly string[] = [...OFFICE_FORMATS.keys()]

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]          // PK\x03\x04
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  return prefix.every((byte, index) => bytes[index] === byte)
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

/** The program that a file is from, by its name alone, or null when it is not
 *  an office file. For words such as "Word files". */
export function officeProgramOf(name: string): string | null {
  const label = OFFICE_FORMATS.get(extensionOf(name))?.label
  if (label === undefined) return null
  return /^(?:Word|Excel|PowerPoint|OpenDocument)/.exec(label)?.[0] ?? 'RTF'
}

/**
 * The office format these bytes are, or null. Both halves have to agree: the
 * extension names the format, and the container has to be the one that format
 * is built on. A `.docx` that is not a ZIP is not a Word document however it is
 * named, and sending it to the engine would only waste an 83 MB download.
 */
export function officeFormatOf(bytes: Uint8Array, name: string): OfficeFormat | null {
  const format = OFFICE_FORMATS.get(extensionOf(name))
  if (format === undefined) return null
  if (format.container === 'zip') return startsWith(bytes, ZIP_MAGIC) ? format : null
  if (format.container === 'ole') return startsWith(bytes, OLE_MAGIC) ? format : null
  // RTF is plain text with a fixed opening token.
  return name.length > 0 && new TextDecoder().decode(bytes.subarray(0, 5)) === '{\\rtf'
    ? format
    : null
}

/** Whether this is an office file locked with a password. Office then puts the
 *  whole document in the older container, as one stream named
 *  "EncryptedPackage". Names in that container are UTF-16. */
export function isLockedOffice(bytes: Uint8Array, name: string): boolean {
  if (OFFICE_FORMATS.get(extensionOf(name))?.container !== 'zip' || !startsWith(bytes, OLE_MAGIC)) return false
  return new TextDecoder('utf-16le').decode(bytes).includes('EncryptedPackage')
}

/** Bytes in, PDF bytes out. Rejection is a thrown Error — the load path in
 *  src/core/load.ts turns it into a message the reader can act on. */
export type OfficeConverter = (bytes: Uint8Array, name: string) => Promise<Uint8Array>
