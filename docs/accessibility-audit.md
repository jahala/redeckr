# Accessibility audit — every screen, every input

The app has a first screen and a board, and the states below. This is the checklist that surface is held to, the measurements taken
against it, and the line between what a machine checks on every run
(`tests/a11y.spec.ts`) and what a person still has to look at.

The bar is WCAG 2.2 AA, read strictly: contrast measured from the pixels as
composited, not from the palette as written down; focus order taken by pressing
Tab; keyboard reach proven by doing the whole job without a mouse.

## The states

| State | What is on screen | Judged |
| --- | --- | --- |
| empty | what the app does, a band with Add files and the promise, and three pictures of the steps | automated + eye |
| loading | which file is being read and out of how many, and a band that fills: on the first screen until there is a page, then above the board | automated + eye |
| ready | page grid, per-page move, rotate and remove, Export live | automated + eye |
| ready, page removed | the same, with a bar that offers to put the page back | automated + eye |
| ready, one page large | the page alone, its number and file name in words, buttons for the page before and after, and Close | automated + eye |
| ready, mid-drag | the picture in flight faded, a piece of the band where the page will land | automated + eye |
| ready, page held | a hint in words above the board, a blue outline round the page | automated + eye |
| ready, saved | a band that says how many pages the PDF has | automated + eye |
| exporting | how many pages are done, in words and with the band; board frozen, pictures dimmed | automated + eye |
| error | refusal list with a reason per file, dismiss button | automated + eye |

## Contrast

Every element carrying text is measured in every state by
`tests/a11y.spec.ts`: it walks the DOM, composites each backdrop and every
`opacity` above the text, and holds the result to 4.5:1 (3:1 for text at 24px,
or bold at 18.66px). Nothing about the palette is written into the test, so a
colour changed anywhere is caught wherever it lands.

The palette and its measured pairs are in [.brand/colors.md](../.brand/colors.md).
One pair is not in it: the words on a button that is switched off are the text
colour at 70%, which is 5.4:1 or more. The brand's own grey for that is under
4.5:1. It is kept for icons, which need 3:1. The focus ring is 3px in the text
colour, and white on blue and on the undo bar (1.4.11, 2.4.11).

Three things were fixed in the first version, and all three were the same
failure — a state signalled by fading the thing that carries the words:

- **Disabled buttons were `opacity: 0.45`**, which put the Export label at
  2.0:1. WCAG exempts disabled controls; the product does not. Unavailable is
  now said with colour and a flat surface.
- **The exporting board was `opacity: 0.55`**, which took every page label to
  2.1:1 — a state nobody could read. The thumbnails dim instead; the text stays
  at full strength, and the words above the board say what is happening.
- **The tile under the pointer was `opacity: 0.35`** while a drag was in
  flight, which took its label, its ordinal and both its buttons to 2.1:1 for
  as long as the mouse button was held down. Only its picture fades now.

## Focus order

- Tab order is document order, verified by pressing Tab and writing down where
  focus lands: Add files → Export → the page grid → the grid's buttons → the bar
  that puts a removed page back. The first screen has an Add files of its own.
  When it goes away, the one on the board takes the focus, and the other way
  round.
- The grid is one composite widget, not two stops per page: exactly one tile is
  tabbable and its five buttons ride with it. Two hundred pages cost the
  keyboard five stops, not a thousand.
- Inside the grid, arrows walk pages; Space or Enter grabs, arrows carry,
  Space/Enter drops, Escape puts back. `#kbd-hint` describes it, and the list
  points at it with `aria-describedby`.
- **Focus survives a rebuild.** Rendering replaces every tile, which used to
  throw focus to the body: rotate a page from the keyboard and the next Tab
  started again at the top of the page. Rotate and remove now put focus back on
  the same control of the same position — and on Add files when the last page
  goes.

## Keyboard reach

The whole job, mouse never touched, is exercised end to end by the sweep: open
the picker from Add files (Enter on the button opens the file input), reorder by
grab-and-carry, rotate, remove, export. The only step a browser cannot give the
keyboard is the operating system's own file dialog.

Drag and drop is a shortcut, never the only road: everything a drag can do to
the order of pages, the arrow keys can do too (`tests/kbd.spec.ts` holds the
grammar, `tests/a11y.spec.ts` holds the surface), and so can single clicks on
the buttons that move a page earlier or later (2.5.7, `tests/board.spec.ts`).

## Reflow

At 400% zoom on the window WCAG measures against there are 320 CSS pixels left
to lay out in, and at that width nothing may ask the reader to scroll sideways
to finish a line (1.4.10). The sweep sets that viewport, drops pages onto the
board and then measures every painted box against it — the document's own
scroll width and each element's left and right edge — so an overflow is caught
wherever it is, and named.

Below 560px the top bar breaks into two lines — the name on one, Add files and
Export sharing the next — and the board has two pages in a row. The buttons
under a page then are at least 24px wide and 42px high (2.5.8).

## Announcements

`#live` (`role="status"`, polite) is the app's one voice, and every change a
sighted user reads off the board goes through it: files being read, pages added
and refused, grabbed, moved, dropped, cancelled, rotated, removed, put back, and the
export finishing. Refusals additionally interrupt through `#errors`
(`role="alert"`), because a file that did not make it into the pack is not news
that can wait.

Thumbnails are marked decorative (`aria-hidden`, `alt=""`): the tile's own label
already says which page of which file it is, and a second telling is noise. When
there is no picture, the words that stand in its place are read.

## Motion

Two things move: the band while a single file is read, and the shadow of a page
under the pointer. `prefers-reduced-motion: reduce` stops both. The words beside
the band say what is happening, so nothing is lost with the motion.

## Still judged by eye, not by machine

- Whether the states are *visually distinct* at a glance, rather than
  merely legible — the check on
  [organizer-ui](tend/organizer-ui.tend.html).
- Thumbnail recognisability: whether a page can be told apart from its
  neighbours at 170px.
- Screen reader phrasing in the wild (VoiceOver, NVDA): the sweep proves the
  announcements are made, not that they read well aloud.
- Text scaled to 200% without the page being zoomed — the browser setting, not
  the pinch. The reflow measurement above covers the zoom, not that.
