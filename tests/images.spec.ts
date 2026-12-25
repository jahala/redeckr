import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { addSource, emptyAssembly } from '../src/core/assembly'
import { exportPdf } from '../src/core/export'
import { blankPng, cameraPhoto, fixtureBytes, loadOrThrow, pageSizesOf } from './helpers'

// Fixture dimensions in pixels. An image smaller than a sheet of paper gets a
// page of its own size, one pixel to one point.
const JPEG_SIZE = [320, 200] as const
const PNG_SIZE = [128, 64] as const

describe('images become PDF pages', () => {
  it('a JPEG becomes one page sized to the image', async () => {
    const jpeg = await loadOrThrow(fixtureBytes('photo.jpg'), 'photo.jpg')
    expect(jpeg.kind).toBe('jpeg')
    expect(jpeg.pageCount).toBe(1)

    const sizes = await pageSizesOf(await exportPdf(addSource(emptyAssembly(), jpeg)))
    expect(sizes).toEqual([JPEG_SIZE])
  })

  it('a PNG becomes one page sized to the image', async () => {
    const png = await loadOrThrow(fixtureBytes('logo.png'), 'logo.png')
    expect(png.kind).toBe('png')
    expect(png.pageCount).toBe(1)

    const sizes = await pageSizesOf(await exportPdf(addSource(emptyAssembly(), png)))
    expect(sizes).toEqual([PNG_SIZE])
  })

  it('images and PDF pages mix in one export', async () => {
    const jpeg = await loadOrThrow(fixtureBytes('photo.jpg'), 'photo.jpg')
    const png = await loadOrThrow(fixtureBytes('logo.png'), 'logo.png')

    const assembly = addSource(addSource(emptyAssembly(), jpeg), png)
    const sizes = await pageSizesOf(await exportPdf(assembly))

    expect(sizes).toEqual([JPEG_SIZE, PNG_SIZE])
  })

  it('a photo gets a page no larger than A4, in its own shape', async () => {
    const wide = await loadOrThrow(blankPng(1600, 1200), 'wide.png')
    const tall = await loadOrThrow(blankPng(1240, 1754), 'scan.png')
    const sizes = await pageSizesOf(await exportPdf(addSource(addSource(emptyAssembly(), wide), tall)))
    expect(sizes.map((size) => size.map(Math.round))).toEqual([[794, 595], [595, 842]])
  })

  it('a photo taken with the camera on its side gets an upright page', async () => {
    const photo = await loadOrThrow(cameraPhoto(6), 'photo.jpg')
    expect(await pageSizesOf(await exportPdf(addSource(emptyAssembly(), photo)))).toEqual([[200, 320]])
  })

  it('leaves no rotation mark in the file, which some readers would apply again', async () => {
    const photo = await loadOrThrow(cameraPhoto(6), 'photo.jpg')
    const doc = await PDFDocument.load(await exportPdf(addSource(emptyAssembly(), photo)))
    const [jpeg] = doc.context.enumerateIndirectObjects()
      .map(([, object]) => object)
      .filter((object) => object instanceof PDFRawStream && object.dict.get(PDFName.of('Filter')) === PDFName.of('DCTDecode'))
    expect((jpeg as PDFRawStream).contents).toEqual(cameraPhoto(1))
  })
})
