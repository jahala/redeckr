/** The accessibility sweep, run rather than promised.
 *
 *  docs/accessibility-audit.md is the checklist; this is the half of it a
 *  machine can hold. Every state the app has — empty, loading, ready,
 *  exporting, error — is driven for real in a real browser and measured as it
 *  is actually painted:
 *
 *    · contrast, computed from the rendered pixels' own colours. Nothing is
 *      written down here about the palette: the audit walks the DOM, blends
 *      each element's colour and every backdrop and opacity above it, and
 *      holds the result to WCAG AA for its size. Change a colour anywhere and
 *      this notices.
 *    · focus order, taken by pressing Tab and writing down where focus lands —
 *      it must follow the document, and every control must be reachable.
 *    · keyboard reach: the whole job — add, reorder, rotate, delete, export —
 *      done without a mouse.
 *    · focus survival: an action that rebuilds the board must leave the
 *      keyboard where it was, not at the top of the page.
 *
 *  The loading and exporting states are sampled from inside a MutationObserver
 *  watching the app's own phase attribute, so the measurement happens in the
 *  state itself rather than in a guess at when it might be on screen. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { BrowserContext, Page } from 'playwright'
import {
  addFiles,
  droppedFile,
  openApp,
  refusals,
  tileCount,
  startApp,
  type ServedApp,
} from './app-harness'
import { fixtureBytes, makePdf } from './helpers'

/** One element the sweep judged too faint to read. */
interface ContrastFailure {
  readonly where: string
  readonly text: string
  readonly ratio: number
  readonly required: number
  readonly foreground: string
  readonly backdrop: string
}

/** The audit, as it runs inside the page. Injected before any script so that
 *  it is available in every state, including from inside an observer that
 *  fires while the app is mid-render. */
const AUDIT = `
window.__a11y = (() => {
  const parse = (value) => {
    const match = /rgba?\\(([^)]+)\\)/.exec(value)
    if (match === null) return null
    const parts = match[1].split(/[\\s,/]+/).filter((p) => p !== '').map(Number)
    return { rgb: parts.slice(0, 3), alpha: parts.length > 3 ? parts[3] : 1 }
  }
  const blend = (fg, bg, alpha) => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha))
  const channel = (c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  const luminance = (rgb) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
  const contrast = (a, b) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (light + 0.05) / (dark + 0.05)
  }
  const show = (rgb) => 'rgb(' + rgb.map((c) => Math.round(c)).join(', ') + ')'

  const chainOf = (element) => {
    const chain = []
    for (let node = element; node !== null; node = node.parentElement) chain.unshift(node)
    return chain
  }

  /** What is behind this element's text once every backdrop and every opacity
   *  above it has been composited, starting from the page's own canvas. */
  const backdropOf = (chain) => {
    let backdrop = [255, 255, 255]
    let opacity = 1
    for (const node of chain) {
      const style = getComputedStyle(node)
      opacity *= Number(style.opacity)
      const background = parse(style.backgroundColor)
      if (background !== null && background.alpha > 0) {
        backdrop = blend(background.rgb, backdrop, background.alpha * opacity)
      }
    }
    return { backdrop, opacity }
  }

  const ownText = (element) => [...element.childNodes]
    .filter((node) => node.nodeType === 3)
    .map((node) => node.textContent.trim())
    .join(' ')
    .trim()

  const painted = (element) => {
    const style = getComputedStyle(element)
    if (style.visibility === 'hidden' || style.display === 'none') return false
    // Screen-reader-only text is clipped away from the pixels; it has no
    // contrast to judge.
    if (style.clipPath.startsWith('inset(50%')) return false
    const box = element.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }

  const describe = (element) => element.tagName.toLowerCase()
    + (element.id === '' ? '' : '#' + element.id)
    + (element.className === '' ? '' : '.' + String(element.className).trim().split(/\\s+/).join('.'))

  const contrastFailures = () => {
    const failures = []
    for (const element of document.querySelectorAll('*')) {
      const text = ownText(element)
      if (text === '' || !painted(element)) continue
      const chain = chainOf(element)
      if (chain.some((node) => !painted(node))) continue
      const { backdrop, opacity } = backdropOf(chain)
      const style = getComputedStyle(element)
      const color = parse(style.color)
      if (color === null) continue
      const foreground = blend(color.rgb, backdrop, color.alpha * opacity)
      const size = Number.parseFloat(style.fontSize)
      const bold = Number(style.fontWeight) >= 700
      const required = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5
      const ratio = contrast(foreground, backdrop)
      if (ratio + 0.005 < required) {
        failures.push({
          where: describe(element),
          text: text.slice(0, 60),
          ratio: Math.round(ratio * 100) / 100,
          required,
          foreground: show(foreground),
          backdrop: show(backdrop),
        })
      }
    }
    return failures
  }

  /** The focus ring has to be visible against what it is drawn on — a ring
   *  nobody can see is the same as no ring at all. */
  const focusRingContrast = () => {
    const focused = document.activeElement
    if (focused === null || focused === document.body) return null
    const style = getComputedStyle(focused)
    const ring = parse(style.outlineColor)
    if (ring === null || style.outlineStyle === 'none') return null
    const { backdrop } = backdropOf(chainOf(focused.parentElement ?? focused))
    return {
      width: Number.parseFloat(style.outlineWidth),
      ratio: Math.round(contrast(blend(ring.rgb, backdrop, ring.alpha), backdrop) * 100) / 100,
    }
  }

  /** Snapshot a state the moment the app enters it, from the observer that
   *  sees it happen — no polling, no guessing at the window. */
  const catchPhase = (phase) => new Promise((resolve) => {
    const take = () => {
      const chip = document.getElementById('busy')
      resolve({
        phase,
        failures: contrastFailures(),
        busyText: chip !== null && !chip.hidden ? (document.getElementById('busy-text')?.textContent ?? '') : '',
      })
    }
    if (document.body.dataset.phase === phase) { take(); return }
    const observer = new MutationObserver(() => {
      if (document.body.dataset.phase !== phase) return
      observer.disconnect()
      take()
    })
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-phase'] })
  })

  return { contrastFailures, focusRingContrast, catchPhase, describe }
})()
`

/** What the browser's own focus landed on, said the way the audit says it. */
async function focusPath(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement
    return element === null || element === document.body
      ? 'body'
      : window.__a11y.describe(element)
  })
}

/** Anything sticking out sideways past the viewport, said in a way that names
 *  what stuck out. A reader who has to scroll left and right to follow a line
 *  is a reader the layout has failed. */
async function sidewaysOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const limit = document.documentElement.clientWidth
    const over: string[] = []
    const width = document.documentElement.scrollWidth
    if (width > limit) over.push(`the document is ${width}px wide in ${limit}px`)
    for (const element of document.querySelectorAll('*')) {
      const box = element.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      if (box.right > limit + 1 || box.left < -1) {
        over.push(`${window.__a11y.describe(element)} spans ${Math.round(box.left)}…${Math.round(box.right)}`)
      }
    }
    return over
  })
}

/** Tab `times` times, writing down where focus lands each time. */
async function tabThrough(page: Page, times: number): Promise<string[]> {
  const seen: string[] = []
  for (let step = 0; step < times; step += 1) {
    await page.keyboard.press('Tab')
    seen.push(await focusPath(page))
  }
  return seen
}

declare global {
  interface Window {
    /** Set by the sweep itself: did the file picker get opened for us? */
    __pickerOpened: boolean
    __a11y: {
      contrastFailures(): ContrastFailure[]
      focusRingContrast(): { width: number; ratio: number } | null
      catchPhase(phase: string): Promise<{ phase: string; failures: ContrastFailure[]; busyText: string }>
      describe(element: Element): string
    }
  }
}

let app: ServedApp
let context: BrowserContext
let page: Page

beforeAll(async () => {
  app = await startApp({ engine: false })
  context = await app.browser.newContext()
  await context.addInitScript(AUDIT)
  page = await openApp(context, app.origin)
}, 120_000)

afterAll(async () => {
  await context?.close()
  await app?.stop()
})

it('the empty screen is legible', async () => {
  expect(await page.evaluate(() => document.body.dataset.phase)).toBe('empty')
  expect(await page.evaluate(() => window.__a11y.contrastFailures())).toEqual([])
  expect(await page.isVisible('#first')).toBe(true)
})

it('the loading and ready screens are legible', async () => {
  const loading = page.evaluate(() => window.__a11y.catchPhase('loading'))
  const heavy = await makePdf(Array.from({ length: 60 }, () => [420, 640] as const))
  const dropped = addFiles(page, [
    droppedFile('heavy.pdf', heavy),
    droppedFile('logo.png', fixtureBytes('logo.png')),
  ])

  const seen = await loading
  expect(seen.busyText, 'the page must say what is happening').not.toBe('')
  expect(seen.failures).toEqual([])

  await dropped
  expect(await refusals(page)).toEqual([])
  expect(await tileCount(page)).toBe(61)
  expect(await page.evaluate(() => document.body.dataset.phase)).toBe('ready')
  expect(await page.evaluate(() => window.__a11y.contrastFailures())).toEqual([])
}, 90_000)

it('focus order follows the document, and every control is reachable', async () => {
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })
  const expected = await page.evaluate(() => {
    const tabbable = [...document.querySelectorAll<HTMLElement>('button, [tabindex]')]
      .filter((element) => element.tabIndex >= 0 && !(element as HTMLButtonElement).disabled)
      .filter((element) => element.getBoundingClientRect().width > 0)
    return tabbable.map((element) => window.__a11y.describe(element))
  })

  const walked = await tabThrough(page, expected.length)
  expect(walked, 'Tab must walk the page in the order the page is written').toEqual(expected)

  // A grid of pages is one stop, not two per page: the tiles are walked with
  // the arrow keys, so Tab leaves the board instead of trudging through it.
  expect(expected.filter((where) => where.includes('tile')).length).toBeLessThanOrEqual(3)

  const ring = await page.evaluate(() => window.__a11y.focusRingContrast())
  expect(ring, 'the focused element must draw a ring').not.toBeNull()
  expect(ring!.width).toBeGreaterThanOrEqual(2)
  expect(ring!.ratio, 'and the ring must be visible against what it is on').toBeGreaterThanOrEqual(3)
})

it('a page stays readable while the pointer is carrying it', async () => {
  // Dragging has a state of its own: the tile left behind is marked as the one
  // in flight, and the mouse user sits in that state for as long as the button
  // is held down. The app's own dragstart handler is what puts the mark on, so
  // that is what is fired here.
  await page.evaluate(() => {
    document.querySelector('#page-grid .tile')
      ?.dispatchEvent(new DragEvent('dragstart', { bubbles: true }))
  })
  expect(
    await page.evaluate(() => document.querySelector('#page-grid .tile')?.className),
    'the drag must actually have started, or this measures nothing',
  ).toContain('drag-source')
  expect(await page.evaluate(() => window.__a11y.contrastFailures())).toEqual([])

  await page.evaluate(() => {
    document.querySelector('#page-grid .tile')
      ?.dispatchEvent(new DragEvent('dragend', { bubbles: true }))
  })
  expect(await page.evaluate(() => document.querySelector('#page-grid .tile')?.className))
    .not.toContain('drag-source')
})

it('the whole job can be done from the keyboard', async () => {
  // Add files: the picker cannot open in a test, but the keyboard has to be
  // able to open it — the button's own click is what does that.
  await page.evaluate(() => {
    window.__pickerOpened = false
    document.getElementById('file-input')?.addEventListener(
      'click',
      (event) => { event.preventDefault(); window.__pickerOpened = true },
    )
  })
  await page.locator('#add-files').focus()
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => window.__pickerOpened)).toBe(true)

  // Reorder: grab the first page, carry it two places, drop it.
  const firstLabel = await page.locator('#page-grid .tile .tile-label').first().textContent()
  await page.locator('#page-grid .tile').first().focus()
  await page.keyboard.press(' ')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press(' ')
  expect(await page.locator('#page-grid .tile').nth(2).locator('.tile-label').textContent())
    .toBe(firstLabel)
  expect(await page.locator('#live').textContent()).toContain('Dropped at position 3')

  // Rotate and delete, by keyboard, from the tile the user is standing on.
  const before = await tileCount(page)
  for (const button of ['larger', 'earlier', 'later', 'rotate']) {
    await page.keyboard.press('Tab')
    expect(await focusPath(page)).toContain(button)
  }
  await page.keyboard.press('Enter')
  expect(await focusPath(page), 'focus must survive the board being rebuilt').toContain('rotate')
  expect(await page.locator('#live').textContent()).toContain('rotated')

  await page.keyboard.press('Tab')
  expect(await focusPath(page)).toContain('delete')
  await page.keyboard.press('Enter')
  expect(await tileCount(page)).toBe(before - 1)
  expect(await focusPath(page), 'focus must survive a page being removed').toContain('delete')
  expect(await page.locator('#live').textContent()).toContain('Removed page')

  // Export, by keyboard, and the exporting screen judged while it is up.
  const exporting = page.evaluate(() => window.__a11y.catchPhase('exporting'))
  await page.locator('#export').focus()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Enter'),
  ])
  const seen = await exporting
  expect(seen.busyText).toContain('Making one PDF of 60 pages')
  expect(seen.failures, 'the frozen board must stay readable').toEqual([])
  expect(download.suggestedFilename()).toBe('merged.pdf')
  await page.waitForFunction(() => document.body.dataset.phase === 'ready')
  // The button is switched off while it works, and the browser then drops focus.
  expect(await page.evaluate(() => document.activeElement?.id), 'focus must return to Export').toBe('export')
}, 90_000)

it('a page shown large is legible, keeps the keyboard in it, and gives it back', async () => {
  await page.locator('.larger').first().focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('.look-stage [data-drawn=large]')
  expect(await page.evaluate(() => window.__a11y.contrastFailures())).toEqual([])
  expect(await focusPath(page)).toBe('button.look-close')
  expect((await page.evaluate(() => window.__a11y.focusRingContrast()))?.ratio).toBeGreaterThanOrEqual(3)
  const reached = await tabThrough(page, 4)
  expect(reached.filter((where) => !where.includes('look') && where !== 'body'), 'the board is out of reach').toEqual([])
  await page.setViewportSize({ width: 320, height: 512 })
  expect((await sidewaysOverflow(page)).filter((over) => over.includes('look'))).toEqual([])
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.keyboard.press('Escape')
  expect(await focusPath(page)).toContain('larger')
}, 60_000)

it('the error screen is legible and announces itself', async () => {
  await page.locator('#add-files').focus()
  await addFiles(page, [
    droppedFile('locked.pdf', fixtureBytes('encrypted.pdf')),
  ])
  const reasons = await refusals(page)
  expect(reasons.length, 'an encrypted PDF must be refused, in words').toBe(1)
  expect(reasons[0]).not.toBe('')
  expect(await page.evaluate(() => document.activeElement?.id), 'focus must return to Add files').toBe('add-files')

  expect(await page.isVisible('#errors')).toBe(true)
  expect(await page.getAttribute('#errors', 'role'), 'a refusal must interrupt').toBe('alert')
  expect(await page.evaluate(() => window.__a11y.contrastFailures())).toEqual([])

  // Dismissing it is a keyboard reach like any other.
  await page.locator('#errors .dismiss').focus()
  expect(await page.getAttribute('#errors .dismiss', 'aria-label')).not.toBeNull()
  await page.keyboard.press('Enter')
  expect(await page.isHidden('#errors')).toBe(true)
  expect(await page.evaluate(() => document.activeElement?.id), 'the button that had focus is gone').toBe('add-files')
}, 60_000)

it('reflows into a 320px viewport without a sideways scroll', async () => {
  // 400% zoom on the 1280px window WCAG measures against leaves 320 CSS pixels
  // to lay out in, and at that width nothing may ask the reader to scroll
  // sideways to finish a line (1.4.10). The board is judged with pages on it,
  // because a grid that reflows while empty proves nothing.
  const narrow = await context.newPage()
  await narrow.setViewportSize({ width: 320, height: 512 })
  await narrow.goto(app.origin, { waitUntil: 'load' })

  expect(await sidewaysOverflow(narrow), 'the empty screen must fit').toEqual([])
  // Our typeface comes late or not at all, and the one in its place can be wider.
  const wide = await narrow.addStyleTag({ content: '* { font-family: Verdana, "DejaVu Sans" !important }' })
  expect(await sidewaysOverflow(narrow), 'also in a wider typeface').toEqual([])
  await wide.evaluate((style) => { (style as Element).remove() })

  await addFiles(narrow, [
    droppedFile('pack.pdf', await makePdf([[300, 400], [420, 640]])),
    droppedFile('logo.png', fixtureBytes('logo.png')),
  ])
  expect(await refusals(narrow)).toEqual([])
  expect(await sidewaysOverflow(narrow), 'and so must the board').toEqual([])
  expect(await narrow.evaluate(() => window.__a11y.contrastFailures())).toEqual([])

  await narrow.close()
}, 90_000)

it('honours a request for less motion', async () => {
  const reduced = await context.newPage()
  await reduced.emulateMedia({ reducedMotion: 'reduce' })
  const moving = async (page: Page): Promise<string> => {
    await page.goto(app.origin, { waitUntil: 'load' })
    return page.evaluate(() => {
      // The band while a single file is read: how far that is cannot be known.
      const busy = document.getElementById('busy') as HTMLElement
      busy.hidden = false
      busy.classList.add('unknown')
      return getComputedStyle(busy.querySelector('i') as HTMLElement, '::before').animationName
    })
  }
  expect(await moving(reduced)).toBe('none')
  await reduced.close()
  const usual = await context.newPage()
  expect(await moving(usual), 'it does move for others').not.toBe('none')
  await usual.close()
})
