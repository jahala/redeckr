// Which characters a font can draw, read from the font itself. The app picks the
// fonts for a document by this (src/core/letters.ts), so it has to be true for
// the files that are served, and nobody keeps a list by hand.
//
// A TrueType or OpenType font holds that in its "cmap" table. Two of its forms
// are in use for Unicode: 4, for numbers up to 65,535, and 12, for all.
// https://learn.microsoft.com/typography/opentype/spec/cmap

/** Runs of characters as numbers in one row: first, last, first, last.
 *  @typedef {number[]} Ranges */

/** @param {DataView} view @param {number} at @returns {Iterable<number>} */
function* format4(view, at) {
  const segments = view.getUint16(at + 6) / 2
  const ends = at + 14
  const starts = ends + segments * 2 + 2
  const deltas = starts + segments * 2
  const offsets = deltas + segments * 2
  for (let segment = 0; segment < segments; segment += 1) {
    const start = view.getUint16(starts + segment * 2)
    const end = view.getUint16(ends + segment * 2)
    const delta = view.getUint16(deltas + segment * 2)
    const offsetAt = offsets + segment * 2
    const offset = view.getUint16(offsetAt)
    for (let code = start; code <= end && code !== 0xffff; code += 1) {
      const found = offset === 0 ? code : view.getUint16(offsetAt + offset + (code - start) * 2)
      // Glyph 0 is the empty box.
      if (offset !== 0 && found === 0) continue
      if (((found + delta) & 0xffff) !== 0) yield code
    }
  }
}

/** @param {DataView} view @param {number} at @returns {Iterable<number>} */
function* format12(view, at) {
  const groups = view.getUint32(at + 12)
  for (let group = 0; group < groups; group += 1) {
    const own = at + 16 + group * 12
    const start = view.getUint32(own)
    const end = view.getUint32(own + 4)
    const glyph = view.getUint32(own + 8)
    for (let code = start; code <= end; code += 1) if (glyph + code - start !== 0) yield code
  }
}

/** The characters of one font. @param {Uint8Array} font @returns {Set<number>} */
function charactersOf(font) {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
  /** @type {Set<number>} */
  const characters = new Set()
  for (let table = 0; table < view.getUint16(4); table += 1) {
    const record = 12 + table * 16
    if (view.getUint32(record) !== 0x636d6170) continue // "cmap"
    const cmap = view.getUint32(record + 8)
    for (let index = 0; index < view.getUint16(cmap + 2); index += 1) {
      const platform = view.getUint16(cmap + 4 + index * 8)
      const encoding = view.getUint16(cmap + 6 + index * 8)
      if (platform !== 0 && !(platform === 3 && (encoding === 1 || encoding === 10))) continue
      const at = cmap + view.getUint32(cmap + 8 + index * 8)
      const format = view.getUint16(at)
      for (const code of format === 4 ? format4(view, at) : format === 12 ? format12(view, at) : []) characters.add(code)
    }
  }
  if (characters.size === 0) throw new Error('this is not a font that says which characters it can draw')
  return characters
}

/** What these fonts can draw together. @param {Uint8Array[]} fonts @returns {Ranges} */
export function coverageOf(...fonts) {
  /** @type {Set<number>} */
  const all = new Set()
  for (const font of fonts) for (const code of charactersOf(font)) all.add(code)
  /** @type {Ranges} */
  const ranges = []
  for (const code of [...all].sort((a, b) => a - b)) {
    if (code === (ranges.at(-1) ?? Number.NaN) + 1) ranges[ranges.length - 1] = code
    else ranges.push(code, code)
  }
  return ranges
}
