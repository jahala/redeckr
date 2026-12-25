import { describe, expect, it } from 'vitest'
import { addSource, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { loadSource } from '../src/core/load'
import { fixtureBytes, loadOrThrow, makePdf, pageSizesOf } from './helpers'

function expectRejected(
  result: Awaited<ReturnType<typeof loadSource>>,
  fileName: string,
): asserts result is { ok: false; error: { file: string; reason: string } } {
  expect(result.ok).toBe(false)
  if (result.ok) return
  expect(result.error.file).toBe(fileName)
  // Readable: a real sentence, not an empty string or a stack trace.
  expect(result.error.reason.length).toBeGreaterThan(10)
  expect(result.error.reason).not.toMatch(/\bat\s+\S+:\d+:\d+/)
}

describe('corrupted input', () => {
  it('rejects a PDF whose body is garbage, naming the file', async () => {
    const garbage = new Uint8Array([
      ...new TextEncoder().encode('%PDF-1.7\n'),
      ...Array.from({ length: 512 }, (_, i) => (i * 37 + 11) % 256),
    ])
    expectRejected(await loadSource(garbage, 'board-pack.pdf'), 'board-pack.pdf')
  })

  it('rejects a PDF that parses but has no readable page tree', async () => {
    // Text after the header parses without throwing, then the page tree is
    // missing — the failure must still come back as a readable rejection.
    const headerOnly = new TextEncoder().encode('%PDF-1.7\ngarbage garbage garbage')
    expectRejected(await loadSource(headerOnly, 'hollow.pdf'), 'hollow.pdf')
  })

  it('rejects bytes that are no known document type', async () => {
    const text = new TextEncoder().encode('just some notes, definitely not a document')
    expectRejected(await loadSource(text, 'notes.txt'), 'notes.txt')
  })

  it('rejects a JPEG whose body is garbage', async () => {
    const brokenJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0,
      ...Array.from({ length: 128 }, (_, i) => (i * 53 + 7) % 256),
    ])
    expectRejected(await loadSource(brokenJpeg, 'photo.jpg'), 'photo.jpg')
  })

  it('tells the truth about a password-protected PDF', async () => {
    // A valid AES-encrypted file (qpdf) is not "damaged" — the rejection
    // must say what is actually wrong.
    const result = await loadSource(fixtureBytes('encrypted.pdf'), 'salary.pdf')
    expectRejected(result, 'salary.pdf')
    if (!result.ok) expect(result.error.reason).toMatch(/password/i)
  })

  it('rejects an empty file', async () => {
    expectRejected(await loadSource(new Uint8Array(0), 'empty.pdf'), 'empty.pdf')
  })

  it('the session survives: a valid PDF loads and exports after the failure', async () => {
    const bad = await loadSource(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00]), 'bad.pdf')
    expect(bad.ok).toBe(false)

    const good = await loadOrThrow(await makePdf([[100, 140], [110, 150]]), 'good.pdf')
    const sizes = await pageSizesOf(await exportPdf(addSource(emptyAssembly(), good)))
    expect(sizes).toEqual([
      [100, 140],
      [110, 150],
    ])
  })

  it.each([
    ['photo.heic', [0, 0, 0, 0x18, ...Buffer.from('ftypheic')], /is a HEIC image.*Save it as a JPEG or PNG/i],
    ['photo.webp', [...Buffer.from('RIFF\0\0\0\0WEBPVP8 ')], /is a WebP image/],
    ['photo.gif', [...Buffer.from('GIF89a')], /is a GIF image/],
    ['scan.tiff', [...Buffer.from('II*\0')], /is a TIFF image/],
    ['scan.tif', [...Buffer.from('MM\0*')], /is a TIFF image/],
  ])('calls %s what it is, and says what to do', async (name, start, reason) => {
    const result = await loadSource(new Uint8Array([...start, ...Array.from({ length: 64 }, () => 0)]), name)
    expectRejected(result, name)
    if (!result.ok) expect(result.error.reason).toMatch(reason)
  })

  it('tells the truth about an office file with a password', async () => {
    // A workbook from the corpus, locked with msoffcrypto-tool.
    const result = await loadSource(fixtureBytes('locked.xlsx'), 'salaries.xlsx')
    expectRejected(result, 'salaries.xlsx')
    if (!result.ok) expect(result.error.reason).toMatch(/password/i)
  })
})
