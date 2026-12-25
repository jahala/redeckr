/** The signs on the buttons: lines on a square of 24, in the colour of the text. */
function icon(path: string): string {
  return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"'
    + ` stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
}

export const EARLIER = icon('M14 6 8 12l6 6')
export const LATER = icon('m10 6 6 6-6 6')
export const ROTATE = icon('M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4')
export const LARGER = icon('M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 15l5 5')
export const CLOSE = icon('m7 7 10 10M17 7 7 17')
