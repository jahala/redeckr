import type { Unlocker } from '../core/load'

/** The only mention of qpdf in what a visitor downloads first. The bundler puts
 *  what is behind this import into /lazy/ (vite.config.ts). */
export const unlockPdf: Unlocker = async (bytes) => {
  try {
    const { decryptWithoutPassword } = await import('./qpdf')
    return await decryptWithoutPassword(bytes)
  } catch (error) {
    throw new Error('the part of the app that opens protected PDFs could not be downloaded.'
      + ' Check your connection, then add the file again.', { cause: error })
  }
}
