import address from '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url'
import type { PDFDocument } from 'pdf-lib'
import type { EmbeddedLetters } from '../core/draw-fields'
import { embedTrueType } from './truetype'

/** Noto Sans is 629 KB, so it is only fetched when a form has an answer that needs
 *  it (src/form-letters/lazy.ts). */
export async function embedNotoSans(document: PDFDocument): Promise<EmbeddedLetters> {
  const response = await fetch(address)
  if (!response.ok) throw new Error(`the font answered ${response.status}`)
  return embedTrueType(document, new Uint8Array(await response.arrayBuffer()), 'NotoSans-Regular')
}
