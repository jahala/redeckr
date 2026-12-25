/** One page, as large as the window allows, to see what it is.
 *
 *  It only shows. Whoever opens it gives the pages as they are then, and hears
 *  which one was in view when it closed. */
import './look.css'
import type { PageRef, Rotation, Source } from '../core/types'
import { CLOSE, EARLIER, LATER } from './icons'
import { drawPdfPage, sizeOf, thumbnailFor, type Size } from './thumbs'

/** The most dots a drawing gets. Safari on a phone gives no more to a canvas. */
const MOST_DOTS = 16_000_000

/** The size of a picture that fills the stage without leaving it. A turn happens
 *  after layout, so this is its size before the turn. */
export function filling(stage: Size, picture: Size, rotation: Rotation): Size {
  const onItsSide = rotation % 180 !== 0
  const scale = Math.min(
    stage.width / (onItsSide ? picture.height : picture.width),
    stage.height / (onItsSide ? picture.width : picture.height),
  )
  return { width: picture.width * scale, height: picture.height * scale }
}

/** How many dots wide to draw a page that is shown at `shown`. */
export function dotsAcross(shown: Size, dotsPerPixel: number): number {
  return Math.floor(Math.min(shown.width * dotsPerPixel, Math.sqrt((MOST_DOTS * shown.width) / shown.height)))
}

function copyOf(picture: HTMLElement): HTMLElement {
  const copy = picture.cloneNode(true) as HTMLElement
  if (picture instanceof HTMLCanvasElement && copy instanceof HTMLCanvasElement) {
    copy.getContext('2d')?.drawImage(picture, 0, 0)
  }
  copy.removeAttribute('style')
  return copy
}

export function openLook(
  pages: readonly PageRef[],
  sources: ReadonlyMap<string, Source>,
  first: number,
  closed: (page: PageRef) => void,
): void {
  // A double click asks twice.
  if (document.querySelector('dialog.look') !== null) return
  const dialog = document.createElement('dialog')
  dialog.className = 'look'
  dialog.setAttribute('aria-label', 'A page, shown large')
  dialog.innerHTML = '<div class="look-stage"></div>'
    + '<div class="look-bar">'
    + `<button type="button" class="look-earlier" aria-label="Page before" title="Page before">${EARLIER}</button>`
    + '<p role="status"><b></b> <span class="look-name"></span> <span class="look-page"></span></p>'
    + `<button type="button" class="look-later" aria-label="Page after" title="Page after">${LATER}</button></div>`
    + `<button type="button" class="look-close" aria-label="Close" title="Close" autofocus>${CLOSE}</button>`
  const part = <T extends HTMLElement>(name: string): T => dialog.querySelector(name) as T
  const stage = part<HTMLDivElement>('.look-stage')
  const earlier = part<HTMLButtonElement>('.look-earlier')
  const later = part<HTMLButtonElement>('.look-later')
  const close = part<HTMLButtonElement>('.look-close')

  let at = first
  /** Which showing this is. A drawing that comes after the next one began is
   *  dropped. */
  let turn = 0

  const place = (picture: HTMLElement, rotation: Rotation, size: Size): Size => {
    const shown = filling({ width: stage.clientWidth, height: stage.clientHeight }, size, rotation)
    picture.style.width = `${shown.width}px`
    picture.style.height = `${shown.height}px`
    picture.style.transform = rotation === 0 ? '' : `rotate(${rotation}deg)`
    stage.replaceChildren(picture)
    return shown
  }

  const showPage = async (): Promise<void> => {
    const mine = ++turn
    const page = pages[at]
    const source = page && sources.get(page.sourceId)
    if (page === undefined || source === undefined) return
    part('b').textContent = `Page ${at + 1} of ${pages.length}`
    part('.look-name').textContent = source.name
    part('.look-page').textContent = source.pageCount > 1 ? `${page.pageIndex + 1}/${source.pageCount}` : ''
    const focused = document.activeElement
    earlier.disabled = at === 0
    later.disabled = at === pages.length - 1
    if ((focused === earlier && earlier.disabled) || (focused === later && later.disabled)) close.focus()

    try {
      // The small picture is there already. It stands in until the page is drawn.
      const small = await thumbnailFor(source, page.pageIndex)
      if (mine !== turn) return
      const size = sizeOf(small)
      const shown = place(copyOf(small), page.rotation, size)
      if (source.kind !== 'pdf') return
      // On a phone the page is no wider than the hand, and people spread it.
      const spread = matchMedia('(hover: none)').matches ? 2 : 1
      const large = await drawPdfPage(source, page.pageIndex, dotsAcross(shown, devicePixelRatio * spread))
      if (mine !== turn) return
      large.dataset.drawn = 'large'
      place(large, page.rotation, size)
    } catch {
      if (mine !== turn) return
      const words = document.createElement('p')
      words.textContent = 'No picture of this page. It will still be in the PDF.'
      stage.replaceChildren(words)
    }
  }

  const go = (by: number): void => {
    const next = at + by
    if (next < 0 || next >= pages.length) return
    at = next
    void showPage()
  }

  const again = (): void => { void showPage() }
  earlier.addEventListener('click', () => go(-1))
  later.addEventListener('click', () => go(1))

  /** Close, and give the keyboard back in the same step. A browser reports a
   *  closed dialog a moment later, when the person may be somewhere else. */
  let over = false
  const end = (): void => {
    if (over) return
    over = true
    turn += 1
    window.removeEventListener('resize', again)
    dialog.close()
    dialog.remove()
    const page = pages[at]
    if (page !== undefined) closed(page)
  }
  close.addEventListener('click', end)
  // Escape, and the back gesture of a phone.
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); end() })
  dialog.addEventListener('close', end)
  // Beside the page, and not on it. The second half of the double click that
  // opened this can land here too, and does not count.
  stage.addEventListener('click', (event) => { if (event.target === stage && event.detail < 2) end() })
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') go(-1)
    else if (event.key === 'ArrowRight') go(1)
  })
  window.addEventListener('resize', again)
  document.body.append(dialog)
  dialog.showModal()
  void showPage()
}
