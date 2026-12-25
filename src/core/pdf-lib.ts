/** pdf-lib, reached on demand.
 *
 *  Every use of pdf-lib in this app happens after a file arrives — parsing a
 *  dropped PDF, embedding an image, writing the export. None of it happens on
 *  first paint, so none of it belongs in the first-paint bundle. Going through
 *  this one dynamic import keeps the library in a chunk of its own and gives
 *  the bundler a single, obvious seam to split on.
 *
 *  The browser caches the module after the first call, so later calls resolve
 *  from memory: this is a one-time cost paid inside an action the reader has
 *  already started, not a delay in front of the app. */

export type PdfLib = typeof import('pdf-lib')

export function pdfLib(): Promise<PdfLib> {
  return import('pdf-lib')
}
