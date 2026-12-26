import type { PDFDocument } from 'pdf-lib'
import type { EmbeddedLetters } from '../core/draw-fields'

/** Scripts that are written one letter after the other, from left to right. In
 *  others letters join or change places, which this does not know how to do. */
const PLAIN = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]*$/u

/** What a reader needs to draw letters. The rest is for programs that lay out
 *  text, which is done by then. */
const NEEDED = ['cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'prep']

type Glyph = { readonly id: number; readonly codePoints: readonly number[]; readonly advanceWidth: number }

/** Put a TrueType font into a document, and after that only the letters that
 *  were used. pdf-lib wants a program of 700 KB for this, which can lay out every
 *  script there is. This gives it the same answers for the plain ones.
 *
 *  `bytes` is changed. The names of the tables and what stands where in them are
 *  from the OpenType specification. */
export async function embedTrueType(document: PDFDocument, bytes: Uint8Array, name: string): Promise<EmbeddedLetters> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = Array.from({ length: view.getUint16(4) }, (_, index) => {
    const entry = bytes.slice(12 + 16 * index, 28 + 16 * index)
    return {
      name: String.fromCharCode(...entry.subarray(0, 4)),
      entry,
      start: view.getUint32(20 + 16 * index),
      length: view.getUint32(24 + 16 * index),
    }
  })
  const table = (wanted: string): number => {
    const found = tables.find((each) => each.name === wanted)
    if (found === undefined) throw new Error(`the font has no table “${wanted}”`)
    return found.start
  }
  const [head, hhea, hmtx, os2, loca, glyf] = [
    table('head'), table('hhea'), table('hmtx'), table('OS/2'), table('loca'), table('glyf'),
  ]
  const glyphOf = glyphFinder(view, table('cmap'))
  const widths = view.getUint16(hhea + 34)
  const used = new Map<number, Glyph>()

  const glyphForCodePoint = (codePoint: number): Glyph => {
    const id = glyphOf(codePoint)
    if (id === 0) throw new Error(`the font has no letter ${codePoint}`)
    const glyph = used.get(codePoint)
      ?? { id, codePoints: [codePoint], advanceWidth: view.getUint16(hmtx + 4 * Math.min(id, widths - 1)) }
    used.set(codePoint, glyph)
    return glyph
  }

  const font = {
    postscriptName: name,
    unitsPerEm: view.getUint16(head + 18),
    bbox: {
      minX: view.getInt16(head + 36), minY: view.getInt16(head + 38),
      maxX: view.getInt16(head + 40), maxY: view.getInt16(head + 42),
    },
    ascent: view.getInt16(hhea + 4),
    descent: view.getInt16(hhea + 6),
    xHeight: view.getInt16(os2 + 86),
    capHeight: view.getInt16(os2 + 88),
    italicAngle: 0,
    head: { macStyle: { italic: false } },
    post: { isFixedPitch: false },
    get characterSet() { return [...used.keys()] },
    glyphForCodePoint,
    layout(text: string) {
      const letters = text.normalize('NFC')
      if (!PLAIN.test(letters)) throw new Error('a script that cannot be laid out here')
      return { glyphs: Array.from(letters, (letter) => glyphForCodePoint(letter.codePointAt(0) as number)) }
    },
  }

  /** Where the drawing of a glyph starts and ends. */
  const drawing = (id: number): readonly [start: number, end: number] => {
    const at = (index: number) => glyf + (view.getUint16(head + 50) === 0
      ? 2 * view.getUint16(loca + 2 * index) : view.getUint32(loca + 4 * index))
    return [at(id), at(id + 1)]
  }

  const keepOnlyUsed = (): void => {
    const keep = new Set([0])
    const add = (id: number): void => {
      if (keep.has(id)) return
      keep.add(id)
      for (const part of partsOf(view, drawing(id))) add(part)
    }
    for (const { id } of used.values()) add(id)
    // Zeros take no room once they are packed, and every number stays right.
    const count = view.getUint16(table('maxp') + 4)
    for (let id = 0; id < count; id += 1) if (!keep.has(id)) bytes.fill(0, ...drawing(id))
    const needed = tables.filter((each) => NEEDED.includes(each.name))
    for (const each of tables) if (!needed.includes(each)) bytes.fill(0, each.start, each.start + each.length)
    bytes.fill(0, 12, 12 + 16 * tables.length)
    needed.forEach(({ entry }, index) => { bytes.set(entry, 12 + 16 * index) })
    view.setUint16(4, needed.length)
  }

  document.registerFontkit({ create: () => font } as unknown as Parameters<PDFDocument['registerFontkit']>[0])
  return { font: await document.embedFont(bytes), keepOnlyUsed }
}

/** Look up the glyph of a character, by its number; 0 when there is none. */
function glyphFinder(view: DataView, cmap: number): (codePoint: number) => number {
  const lists = Array.from({ length: view.getUint16(cmap + 2) }, (_, index) => cmap + view.getUint32(cmap + 8 + 8 * index))
  const list = lists.find((start) => view.getUint16(start) === 12)
  if (list === undefined) throw new Error('the font has no list of all its letters')
  const groups = Array.from({ length: view.getUint32(list + 12) }, (_, index) => {
    const at = list + 16 + 12 * index
    return { first: view.getUint32(at), last: view.getUint32(at + 4), glyph: view.getUint32(at + 8) }
  })
  return (codePoint) => {
    const group = groups.find(({ first, last }) => first <= codePoint && codePoint <= last)
    return group === undefined ? 0 : group.glyph + codePoint - group.first
  }
}

/** The glyphs that a glyph is put together from, as “ł” may be from “l” and a
 *  stroke. */
function partsOf(view: DataView, [start, end]: readonly [number, number]): number[] {
  const parts: number[] = []
  if (start === end || view.getInt16(start) >= 0) return parts
  for (let at = start + 10, more = true; more;) {
    const flags = view.getUint16(at)
    parts.push(view.getUint16(at + 2))
    at += 4 + ((flags & 0x1) === 0 ? 2 : 4)
    if ((flags & 0x8) !== 0) at += 2
    else if ((flags & 0x40) !== 0) at += 4
    else if ((flags & 0x80) !== 0) at += 8
    more = (flags & 0x20) !== 0
  }
  return parts
}
