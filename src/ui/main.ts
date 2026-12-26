import './app.css'
import {
  addSource,
  deletePage,
  emptyAssembly,
  insertPage,
  movePage,
  rotatePage,
} from '../core/assembly'
import { OFFICE_EXTENSIONS, officeFormatOf, officeProgramOf, type OfficeConverter } from '../core/office'
import type { Assembly, Loaded, LoadFailure, PageRef, Source } from '../core/types'
import { convertOfficeToPdf } from '../engine/lazy'
import { formLetters } from '../form-letters/lazy'
import { unlockPdf } from '../unlock/lazy'
import { countVisit } from './count'
import { kbdStep, type Grip, type KbdStep } from './kbd'
import { loadFont } from './font'
import { CLOSE, EARLIER, LARGER, LATER, ROTATE } from './icons'
import { registerServiceWorker } from './offline'
import { sharpen, show, thumbnailFor } from './thumbs'

// All mutable state lives here, at the edge; the core stays pure.
let assembly: Assembly = emptyAssembly()
let dragFrom: number | null = null
let grip: Grip | null = null
let focusIndex = 0
/** Files still to be read, in the order they were added. */
const waiting: File[] = []
/** What is being read, or null. */
let reading: Progress | null = null
/** The question whether the converter may be downloaded, or null. */
let asking: { readonly bytes: number; readonly about: File; readonly answer: (yes: boolean) => void } | null = null
/** Whether somebody has said yes to that. It holds as long as the page is open. */
let mayDownload = false
/** The PDF that is being made, or null. */
let exporting: Progress | null = null
/** People send this file on, so it says what it is and not where it was made. */
const FILE_NAME = 'merged.pdf'
const NOT_MADE = 'The PDF was not made'
/** Whether somebody has started to choose or drag a file. */
let begun = false
/** The pages as they were last exported: what a person already has on disk. */
let saved: readonly PageRef[] = []

/** How far some work has come. */
type Progress = {
  readonly text: string
  /** The same in numbers, as "3 of 5 files". */
  readonly count: string
  /** The part that is done, from 0 to 1, or null when nobody can know. */
  readonly share: number | null
}

/** The page that was removed last, and where it was. */
let removed: { readonly page: PageRef; readonly index: number } | null = null

const addButton = document.getElementById('add-files') as HTMLButtonElement
const exportButton = document.getElementById('export') as HTMLButtonElement
const startButton = document.getElementById('start') as HTMLButtonElement
const removedBar = document.getElementById('removed') as HTMLDivElement
const removedText = document.getElementById('removed-text') as HTMLSpanElement
const putBackButton = document.getElementById('put-back') as HTMLButtonElement
const fileInput = document.getElementById('file-input') as HTMLInputElement
const savedBand = document.getElementById('saved') as HTMLParagraphElement
const errorBox = document.getElementById('errors') as HTMLDivElement
const strip = document.getElementById('strip') as HTMLDivElement
const busyBand = document.getElementById('busy') as HTMLDivElement
const busyText = document.getElementById('busy-text') as HTMLElement
const busyCount = document.getElementById('busy-count') as HTMLSpanElement
const askBand = document.getElementById('ask') as HTMLDivElement
const askText = askBand.querySelector('b') as HTMLElement
const askYes = document.getElementById('ask-yes') as HTMLButtonElement
const askNo = document.getElementById('ask-no') as HTMLButtonElement
const heldHint = document.getElementById('held') as HTMLParagraphElement
const grid = document.getElementById('page-grid') as HTMLOListElement
const live = document.getElementById('live') as HTMLDivElement
const status = document.getElementById('status') as HTMLSpanElement
const about = document.getElementById('about') as HTMLParagraphElement

type Phase = 'empty' | 'loading' | 'asking' | 'ready' | 'exporting'

function phase(): Phase {
  if (exporting !== null) return 'exporting'
  if (asking !== null) return 'asking'
  if (reading !== null) return 'loading'
  return assembly.pages.length === 0 ? 'empty' : 'ready'
}

/** "1 page", "2 pages". */
function count(number: number, thing: string): string {
  return `${number} ${thing}${number === 1 ? '' : 's'}`
}

/** Whether the pages are exactly those of the last PDF that was made. */
function isSaved(): boolean {
  return assembly.pages.length === saved.length
    && assembly.pages.every((page, index) => page === saved[index])
}

function setPages(pages: readonly PageRef[]): void {
  // Any pointer-driven change invalidates a keyboard grip's indexes.
  grip = null
  assembly = { ...assembly, pages }
  render()
}

/** Say something out loud. The live region is the app's only voice, so every
 *  change a sighted user reads off the board goes through here — a screen
 *  reader user who rotates a page and hears nothing has no way to know it
 *  worked. */
function say(message: string): void {
  live.textContent = message
}

/** Put focus back where the user was standing.
 *
 *  Rendering replaces every tile, which throws focus to the document body:
 *  press Enter on a rotate button and the next Tab starts again from the top
 *  of the page. So focus is restored deliberately, onto the same control of
 *  the same position — or, when that page was the one deleted, onto whatever
 *  now occupies its place, and onto Add files when nothing does. */
function refocus(index: number, control: string): void {
  if (grid.children.length === 0) {
    adder().focus()
    return
  }
  focusIndex = Math.min(index, grid.children.length - 1)
  const tile = rove(focusIndex)
  if (tile === undefined) return
  ;(tile.querySelector<HTMLElement>(`${control}:not(:disabled)`) ?? tile).focus()
}

/** The button that adds files: the first screen and the board have one each. */
function adder(): HTMLButtonElement {
  return assembly.pages.length === 0 ? startButton : addButton
}

/** A page in the words on its tile: the file, and which page of it. */
function nameOf(page: PageRef): string {
  const source = assembly.sources.get(page.sourceId)
  if (source === undefined) throw new Error(`unknown source ${page.sourceId}`)
  return source.kind === 'pdf' ? `page ${page.pageIndex + 1} of ${source.name}` : source.name
}

function remove(index: number): void {
  const page = assembly.pages[index]
  if (page === undefined) return
  removed = { page, index }
  setPages(deletePage(assembly.pages, index))
  say(`Removed ${nameOf(page)}. ${count(assembly.pages.length, 'page')} left. “Put it back” is after the last page.`)
  refocus(index, '.delete')
}

function putBack(): void {
  if (removed === null) return
  const { page, index } = removed
  removed = null
  setPages(insertPage(assembly.pages, index, page))
  const at = assembly.pages.indexOf(page)
  say(`Put ${nameOf(page)} back at position ${at + 1} of ${assembly.pages.length}.`)
  focusTile(at)
}

/** Move a page one place, and go along with it. */
function step(index: number, by: -1 | 1, control: string): void {
  setPages(movePage(assembly.pages, index, index + by))
  say(`Moved to position ${index + by + 1} of ${assembly.pages.length}.`)
  refocus(index + by, control)
}

/** What the person was on when it was switched off or taken away: a browser
 *  then lets go of the focus. */
let resting: 'adding' | 'export' | null = null

/** Switch the buttons on or off without losing the person's place. It is
 *  given back when the work is done, unless they have gone elsewhere by then. */
function setButtons(current: Phase): void {
  const busy = current !== 'empty' && current !== 'ready'
  const focused = document.activeElement
  const onButton = focused === exportButton
    || [startButton, addButton, askYes, askNo].some((button) => button === focused)
  if (busy && onButton) resting = focused === exportButton ? 'export' : 'adding'
  strip.hidden = busy
  addButton.disabled = busy
  exportButton.disabled = current !== 'ready'
  if (current === 'asking' && resting !== null && (onButton || document.activeElement === document.body)) askYes.focus()
  if (busy || resting === null) return
  if (onButton || focused === document.body) (resting === 'export' ? exportButton : adder()).focus()
  resting = null
}

function clearErrors(): void {
  errorBox.hidden = true
  errorBox.querySelector('ul')!.replaceChildren()
}

function showErrors(title: string, failures: readonly LoadFailure[]): void {
  const lines = failures.map(({ file, reason }) => {
    const line = document.createElement('li')
    const name = document.createElement('b')
    name.textContent = file
    line.append(name, ` ${reason}`)
    return line
  })
  errorBox.querySelector('h2')!.textContent = title
  errorBox.querySelector('ul')!.replaceChildren(...lines)
  errorBox.hidden = false
}

/** Read files onto the board, one at a time and in the order they were added.
 *
 *  Files can be dropped while others are still being read. They join the queue
 *  of the reading that is under way, so there is one order, one moment when the
 *  board is complete, and one list of what was refused. */
async function addFiles(files: readonly File[]): Promise<void> {
  if (files.length === 0) return
  waiting.push(...files)
  say(`Reading ${count(waiting.length, 'file')}`)
  if (reading !== null) {
    if (asking !== null) showQuestion()
    return
  }

  const failures: LoadFailure[] = []
  const leftOut: File[] = []
  let added = 0
  let done = 0
  clearErrors()
  for (let file = waiting.shift(); file !== undefined; file = waiting.shift()) {
    done += 1
    const result = await readFile(file, done, done + waiting.length)
    if (result === 'left out') {
      leftOut.push(file, ...waiting.filter(isOffice))
      waiting.splice(0, waiting.length, ...waiting.filter((other) => !isOffice(other)))
    } else if (result.ok) {
      assembly = addSource(assembly, result.value)
      added += result.value.pageCount
    } else {
      failures.push(result.error)
    }
  }
  reading = null
  if (added > 0) tell('files_added')
  const refused = `${count(failures.length, 'file')} ${failures.length === 1 ? 'was' : 'were'} not added`
  if (failures.length > 0) showErrors(refused, failures)
  render()
  const [first] = leftOut
  say([
    ...(added === 0 && first !== undefined && failures.length === 0 ? []
      : [`${count(added, 'page')} added, ${assembly.pages.length} on the board.`]),
    ...(failures.length > 0 ? [`${refused}.`] : []),
    ...(first === undefined ? [] : [leftOut.length === 1 ? `${first.name} was left out.` : `${leftOut.length} files were left out.`]),
  ].join(' '))
}

const isOffice = (file: File): boolean => officeProgramOf(file.name) !== null

/** Ask whether the converter may be downloaded, for all the files that need it. */
async function askToDownload(bytes: number, about: File): Promise<boolean> {
  if (mayDownload) return true
  mayDownload = await new Promise<boolean>((answer) => {
    asking = { bytes, about, answer }
    render()
    say(`${askBand.querySelector('p')!.textContent} ${askYes.textContent}, or ${askNo.textContent.toLowerCase()}?`)
    askBand.scrollIntoView({ block: 'nearest' })
  })
  asking = null
  render()
  return mayDownload
}

/** Write the question for the files that wait for the answer now. */
function showQuestion(): void {
  askBand.hidden = asking === null
  if (asking === null) return
  const files = [asking.about, ...waiting.filter(isOffice)]
  const programs = new Set(files.map(({ name }) => officeProgramOf(name)))
  askText.textContent = `${programs.size === 1 ? [...programs].join() : 'Office'} files need a converter of ${Math.round(asking.bytes / 1e6)} MB.`
  askNo.textContent = files.length === 1 ? 'Leave this file out' : `Leave these ${files.length} files out`
}

/** The code that reads and writes PDFs comes when it is first needed: the page
 *  has to be small to be there at once. The service worker keeps all of it. */
async function part<T>(download: Promise<T>): Promise<T> {
  try {
    return await download
  } catch (cause) {
    throw new Error('A part of the app could not be downloaded. Check your connection, then try again.', { cause })
  }
}

/** Read one file: the one at place `at` of `total`. It is left out when it needs
 *  the converter and somebody does not want to download that. */
async function readFile(file: File, at: number, total: number): Promise<Loaded<Source> | 'left out'> {
  const doing = (what: string): Progress => ({
    text: `${what} ${file.name}`,
    count: total === 1 ? '' : `${at} of ${total} files`,
    share: total === 1 ? null : (at - 1) / total,
  })
  const now = (progress: Progress): void => {
    reading = progress
    showProgress(progress)
  }
  reading = doing('Reading')
  render()
  const refused = (reason: string): Loaded<Source> => ({ ok: false, error: { file: file.name, reason } })
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    return refused('could not be read from disk.')
  }
  try {
    const { loadSource } = await part(import('../core/load'))
    if (officeFormatOf(bytes, file.name) !== null) now(doing('Converting'))
    let told = false
    let leftOut = false
    const may = async (all: number): Promise<boolean> => {
      leftOut = !await askToDownload(all, file)
      return !leftOut
    }
    const convert: OfficeConverter = (document, name) => convertOfficeToPdf(document, name, may, (arrived, all) => {
      if (arrived === all) {
        now(doing('Converting'))
        return
      }
      if (!told) say(GETTING_CONVERTER)
      told = true
      now({
        text: GETTING_CONVERTER,
        count: `${Math.floor(arrived / 1e6)} of ${Math.round(all / 1e6)} MB`,
        share: arrived / all,
      })
    })
    const loaded = await loadSource(bytes, file.name, { convert, unlock: unlockPdf })
    return leftOut ? 'left out' : loaded
  } catch (error) {
    return refused(`could not be added. ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Some 83 MB, on the first office file. */
const GETTING_CONVERTER = 'Getting the Office converter ready. This happens once.'

/** What pressed last: a finger that lands on a page may be about to drag it or
 *  to scroll, so only a mouse opens a page by the page itself. */
let pressedBy = ''
document.addEventListener('pointerdown', (event) => { pressedBy = event.pointerType }, true)

/** Show a page large, and come back to the page that was in view last. */
function enlarge(index: number): void {
  const { pages, sources } = assembly
  void part(import('./look')).then(({ openLook }) => {
    openLook(pages, sources, index, (page) => refocus(Math.max(assembly.pages.indexOf(page), 0), '.larger'))
  }).catch((error: unknown) => {
    showErrors('The page was not shown', [{ file: sources.get(pages[index]?.sourceId ?? '')?.name ?? '', reason: `could not be shown large. ${error instanceof Error ? error.message : String(error)}` }])
  })
}

function tileFor(ref: PageRef, index: number): HTMLLIElement {
  const source = assembly.sources.get(ref.sourceId)
  if (source === undefined) throw new Error(`unknown source ${ref.sourceId}`)

  const tile = document.createElement('li')
  tile.className = 'tile'
  tile.draggable = true
  tile.dataset.index = String(index)
  if (grip !== null && grip.at === index) tile.classList.add('grabbed')

  const ordinal = document.createElement('b')
  ordinal.className = 'tile-ordinal'
  ordinal.textContent = String(index + 1)

  const thumbBox = document.createElement('div')
  thumbBox.className = 'thumb-box pending'
  // A picture of the page, for the eye only: the tile says which page it is.
  thumbBox.setAttribute('aria-hidden', 'true')
  void thumbnailFor(source, ref.pageIndex)
    .then((element) => {
      const shown = element instanceof HTMLCanvasElement
        ? element
        : (element.cloneNode(true) as HTMLElement)
      thumbBox.classList.remove('pending')
      show(thumbBox, shown, ref.rotation)
      fitPictures()
    })
    .catch(() => {
      thumbBox.classList.remove('pending')
      thumbBox.classList.add('failed')
      thumbBox.removeAttribute('aria-hidden')
      thumbBox.textContent = 'No picture of this page. It will still be in the PDF.'
    })

  thumbBox.addEventListener('click', () => { if (pressedBy !== 'touch') enlarge(index) })

  const label = document.createElement('p')
  label.className = 'tile-label'
  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = source.name
  label.append(name)
  label.title = source.name
  let spokenName = source.name
  if (source.pageCount > 1) {
    // Apart from the name, so that a long name is cut and the number never is.
    const number = document.createElement('span')
    number.className = 'tile-page'
    number.textContent = `${ref.pageIndex + 1}/${source.pageCount}`
    label.append(number)
    spokenName += `, page ${ref.pageIndex + 1} of ${source.pageCount}`
  }
  tile.setAttribute('aria-label', `Page ${index + 1} of ${assembly.pages.length}: ${spokenName}`)

  const button = (className: string, icon: string, title: string, spoken: string, act: () => void) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = className
    element.innerHTML = icon
    element.title = title
    element.setAttribute('aria-label', spoken)
    element.addEventListener('click', act)
    return element
  }
  const earlier = button('earlier', EARLIER, 'Move earlier', `Move page ${index + 1} earlier`,
    () => step(index, -1, '.earlier'))
  const later = button('later', LATER, 'Move later', `Move page ${index + 1} later`,
    () => step(index, 1, '.later'))
  earlier.disabled = index === 0
  later.disabled = index === assembly.pages.length - 1
  const rotate = button('rotate', ROTATE, 'Rotate 90° clockwise', `Rotate page ${index + 1} 90 degrees clockwise`, () => {
    const pages = rotatePage(assembly.pages, index, 1)
    setPages(pages)
    say(`Page ${index + 1} rotated to ${pages[index]?.rotation ?? 0} degrees.`)
    refocus(index, '.rotate')
  })
  const discard = button('delete', CLOSE, 'Remove this page', `Remove page ${index + 1}`, () => remove(index))

  const larger = button('larger', LARGER, 'Show large', `Show page ${index + 1} large`, () => enlarge(index))

  const tools = document.createElement('div')
  tools.className = 'tile-tools'
  tools.append(earlier, ordinal, later, rotate, discard)

  tile.append(thumbBox, larger, label, tools)
  setTabbable(tile, index === focusIndex)

  tile.addEventListener('dragstart', (event) => {
    grip = null
    dragFrom = index
    tile.classList.add('drag-source')
    event.dataTransfer?.setData('text/plain', String(index))
  })
  tile.addEventListener('dragend', () => {
    dragFrom = null
    render()
  })

  return tile
}

/** Where a page that is let go here would land: before or after the nearest
 *  page. The space between two pages counts too, because the band that shows
 *  the place stands in it. */
function landing(event: DragEvent): { tile: HTMLElement; index: number; before: boolean } | null {
  let nearest = Infinity
  let found: { tile: HTMLElement; index: number; before: boolean } | null = null
  for (const [index, child] of [...grid.children].entries()) {
    const box = child.getBoundingClientRect()
    const away = Math.hypot(
      Math.max(box.left - event.clientX, 0, event.clientX - box.right),
      Math.max(box.top - event.clientY, 0, event.clientY - box.bottom),
    )
    if (away >= nearest) continue
    nearest = away
    found = { tile: child as HTMLElement, index, before: event.clientX < box.left + box.width / 2 }
  }
  return found
}

function clearLanding(): void {
  for (const tile of grid.querySelectorAll('.drop-before, .drop-after')) tile.classList.remove('drop-before', 'drop-after')
}

grid.addEventListener('dragover', (event) => {
  if (dragFrom === null) return
  event.preventDefault()
  clearLanding()
  const place = landing(event)
  if (place !== null && place.index !== dragFrom) place.tile.classList.add(place.before ? 'drop-before' : 'drop-after')
})
grid.addEventListener('dragleave', (event) => {
  if (!(event.relatedTarget instanceof Node && grid.contains(event.relatedTarget))) clearLanding()
})
grid.addEventListener('drop', (event) => {
  const place = landing(event)
  if (dragFrom === null || place === null) return
  event.preventDefault()
  const from = dragFrom
  dragFrom = null
  if (place.index === from) return
  const to = place.before ? place.index : place.index + 1
  setPages(movePage(assembly.pages, from, from < to ? to - 1 : to))
})

/** Say how far some work has come, in words and with the band. */
function showProgress({ text, count: numbers, share }: Progress): void {
  busyText.textContent = text
  busyCount.textContent = numbers
  busyBand.classList.toggle('unknown', share === null)
  if (share === null) busyBand.style.removeProperty('--share')
  else busyBand.style.setProperty('--share', `${Math.round(share * 1000) / 10}%`)
}

let fitting = 0

/** Draw the pages at the size they now have on the screen, once per frame. */
function fitPictures(): void {
  if (fitting !== 0) return
  fitting = requestAnimationFrame(() => {
    fitting = 0
    sharpen([...grid.querySelectorAll<HTMLCanvasElement>('.thumb-box canvas')])
  })
}

function render(): void {
  const current = phase()
  const { pages } = assembly
  document.body.dataset.phase = current
  document.body.dataset.screen = pages.length === 0 ? 'first' : 'board'
  focusIndex = Math.min(focusIndex, Math.max(pages.length - 1, 0))
  grid.replaceChildren(...pages.map(tileFor))
  removedBar.hidden = removed === null
  removedText.textContent = removed === null ? '' : `Removed ${nameOf(removed.page)}`
  heldHint.hidden = grip === null
  heldHint.textContent = grip === null ? '' : held(grip)
  savedBand.hidden = current !== 'ready' || !isSaved()
  if (!savedBand.hidden) savedBand.textContent = `Saved as one PDF with ${count(pages.length, 'page')}.`
  const progress = exporting ?? reading
  busyBand.hidden = progress === null || asking !== null
  showQuestion()
  if (progress !== null) showProgress(progress)
  setButtons(current)
  const files = new Set(pages.map((page) => page.sourceId)).size
  status.textContent = pages.length === 0 ? '' : `${count(pages.length, 'page')} from ${count(files, 'file')}`
}

// The picker offers exactly what loadSource accepts, office formats included:
// a file the app can convert but the dialog greys out is a promise not kept.
fileInput.accept = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  ...OFFICE_EXTENSIONS.map((extension) => `.${extension}`),
].join(',')

/** A tile and the buttons on it are one stop, not five: a board of two
 *  hundred pages must not be a thousand presses of Tab between the header and
 *  the footer. Inside the tile the arrow keys move, and Tab reaches its
 *  buttons — the ordinary composite-widget bargain. */
function setTabbable(tile: HTMLElement, tabbable: boolean): void {
  tile.tabIndex = tabbable ? 0 : -1
  for (const button of tile.querySelectorAll('button')) button.tabIndex = tabbable ? 0 : -1
}

/** Roving tabindex: exactly one tile is tabbable. */
function rove(index: number): HTMLElement | undefined {
  const tiles = [...grid.children] as HTMLElement[]
  tiles.forEach((tile, at) => setTabbable(tile, at === index))
  return tiles[index]
}

function focusTile(index: number): void {
  rove(index)?.focus()
}

/** What somebody can do with a page they hold with the keyboard. */
function held(page: Grip): string {
  return `Page ${page.at + 1} is held. Arrow keys move it, Enter lets go, Escape puts it back.`
}

function announce(step: KbdStep): void {
  const total = assembly.pages.length
  const { grip: holding, focus } = step.state
  if (step.action === 'grab' && holding !== null) {
    say(held(holding))
  } else if (step.action === 'move') {
    say(`Moved to position ${(holding?.at ?? focus) + 1} of ${total}.`)
  } else if (step.action === 'drop') {
    say(`Dropped at position ${focus + 1} of ${total}.`)
  } else if (step.action === 'cancel') {
    say(`Put back at position ${focus + 1}.`)
  }
}

grid.addEventListener('focusin', (event) => {
  const tile = event.target instanceof Element ? event.target.closest('.tile') : null
  if (tile instanceof HTMLElement && tile.dataset.index !== undefined) {
    focusIndex = Number(tile.dataset.index)
  }
})

grid.addEventListener('keydown', (event) => {
  // Only keys aimed at a tile itself — never those bound for its buttons.
  if (!(event.target instanceof HTMLElement) || !event.target.classList.contains('tile')) return
  const step = kbdStep({ pages: assembly.pages, focus: focusIndex, grip }, event.key)
  if (!step.handled) return
  event.preventDefault()
  focusIndex = step.state.focus
  if (step.action === 'focus') {
    // Focus walk: move focus without rebuilding the grid.
    focusTile(focusIndex)
    return
  }
  assembly = { ...assembly, pages: step.state.pages }
  grip = step.state.grip
  render()
  focusTile(focusIndex)
  announce(step)
})

for (const button of [addButton, startButton]) button.addEventListener('click', () => fileInput.click())

for (const button of document.querySelectorAll('.dismiss')) button.innerHTML = CLOSE
errorBox.querySelector('.dismiss')?.addEventListener('click', () => {
  clearErrors()
  adder().focus()
})

askYes.addEventListener('click', () => asking?.answer(true))
askNo.addEventListener('click', () => asking?.answer(false))

putBackButton.addEventListener('click', putBack)
removedBar.querySelector('.dismiss')?.addEventListener('click', () => {
  removed = null
  render()
  refocus(focusIndex, '.tile')
})
document.addEventListener('keydown', (event) => {
  if (removed === null || document.querySelector('dialog[open]') !== null || event.key.toLowerCase() !== 'z' || event.shiftKey || !(event.ctrlKey || event.metaKey)) return
  event.preventDefault()
  putBack()
})

fileInput.addEventListener('click', () => { begun = true })
fileInput.addEventListener('change', () => {
  void addFiles([...(fileInput.files ?? [])])
  fileInput.value = ''
})

document.body.addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes('Files') !== true) return
  event.preventDefault()
  begun = true
  document.body.classList.add('dragging-files')
})
document.body.addEventListener('dragleave', (event) => {
  if (event.relatedTarget === null) document.body.classList.remove('dragging-files')
})
document.body.addEventListener('drop', (event) => {
  if (event.dataTransfer?.types.includes('Files') !== true) return
  event.preventDefault()
  document.body.classList.remove('dragging-files')
  void addFiles([...event.dataTransfer.files])
})

exportButton.addEventListener('click', () => {
  const { pages } = assembly
  const making = (done: number): Progress => ({
    text: `Making one PDF of ${count(pages.length, 'page')}`,
    count: `${done} of ${pages.length}`,
    share: done / pages.length,
  })
  // A file that was refused is still not in it. Only an older failure to export goes.
  if (errorBox.querySelector('h2')!.textContent === NOT_MADE) clearErrors()
  exporting = making(0)
  say(exporting.text)
  render()
  void part(import('../core/export')).then(({ exportPdf }) => exportPdf(assembly, async (done) => {
    exporting = making(done)
    showProgress(exporting)
    // Time for the browser to draw it.
    await new Promise((resolve) => { setTimeout(resolve) })
  }, formLetters))
    .then((bytes) => {
      const url = URL.createObjectURL(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = FILE_NAME
      link.click()
      URL.revokeObjectURL(url)
      saved = pages
      tell('pdf_saved')
      say(`Saved as ${FILE_NAME}, with ${count(pages.length, 'page')}.`)
    })
    .catch((error: unknown) => {
      showErrors(NOT_MADE, [{
        file: FILE_NAME,
        reason: `could not be put together. ${error instanceof Error ? error.message : String(error)}`,
      }])
    })
    .finally(() => {
      exporting = null
      render()
    })
})

// The board lives in this tab alone. Closing it with pages that were never
// exported loses them, so the browser is asked to check first.
window.addEventListener('beforeunload', (event) => {
  if (reading !== null || (assembly.pages.length > 0 && !isSaved())) event.preventDefault()
})

// The board gets another width, or the page another zoom or another screen.
new ResizeObserver(fitPictures).observe(grid)
window.addEventListener('resize', fitPictures)

render()

loadFont()
const tell = countVisit(about)

// Offline is a promise the app keeps by itself, after the first paint.
registerServiceWorker(() => !begun && phase() === 'empty')
