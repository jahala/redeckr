/** What the two fidelity pages put on `window` for fidelity-render.mjs. */
interface Window {
  /** fidelity-convert.html */
  engineReady: Promise<void>
  convertToPdf(name: string, base64: string): Promise<string>
  /** fidelity-raster.html */
  rasterReady: Promise<void>
  rasterise(pdfBase64: string, width: number): Promise<string[]>
}
