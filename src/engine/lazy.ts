/** The seam that keeps the engine off the first paint.
 *
 *  This file is tiny on purpose: it is the only thing in the first-paint graph
 *  that mentions the engine, and it mentions it through a dynamic import. The
 *  bundler splits everything behind that import into its own chunk, so a
 *  visitor who only merges PDFs downloads none of it — and the moment an office
 *  file is dropped, one request brings it in.
 *
 *  tests/lazy.spec.ts holds this contract to the wall: no engine bytes before
 *  an office file, engine bytes immediately after one. */
import type { MayDownload, Progress } from './client'

export async function convertOfficeToPdf(
  bytes: Uint8Array,
  name: string,
  mayDownload: MayDownload,
  onProgress: Progress,
): Promise<Uint8Array> {
  const { convertWithEngine } = await import('./client')
  return convertWithEngine(bytes, name, mayDownload, onProgress)
}
