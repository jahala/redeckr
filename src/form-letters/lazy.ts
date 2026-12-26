import type { FormLetters } from '../core/draw-fields'

/** The only mention of the font for forms in what a visitor downloads first. The
 *  bundler puts what is behind this import into /lazy/ (vite.config.ts). */
export const formLetters: FormLetters = async (document) => {
  try {
    const { embedNotoSans } = await import('./noto-sans')
    return await embedNotoSans(document)
  } catch (error) {
    throw new Error('The letters for a form field could not be downloaded.'
      + ' Check your connection, then export again.', { cause: error })
  }
}
