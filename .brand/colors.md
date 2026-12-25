# Brand Colors: reDeckr

## Primary Palette

| Role | Hex | RGB | CMYK | Usage |
|------|-----|-----|------|-------|
| Primary | #2140D6 | rgb(33,64,214) | undecided | The band, the one main button, progress, where a page lands |
| Primary deep | #1730A8 | rgb(23,48,168) | undecided | The main button under the pointer; the empty part of progress on the band |
| Text | #14213D | rgb(20,33,61) | undecided | All words and icons; the undo bar; the focus ring |
| Background | #E3E8EF | rgb(227,232,239) | undecided | The desk behind the pages |
| Paper | #FFFFFF | rgb(255,255,255) | undecided | Pages, the top bar, words on blue |
| Bar | #CFD8E4 | rgb(207,216,228) | undecided | The bar with the name under each page; a button under the pointer; the empty part of progress on the desk |
| Quiet | #6D7990 | rgb(109,121,144) | undecided | Outline of the second button; a button that cannot be used now |

## Semantic Roles

| Role | Hex | Usage |
|------|-----|-------|
| Error | #9C1F18 | A file that was not added |

## Extended Palette

Only inside the drawing of the pile, never on a screen's own parts.

| Role | Hex | Usage |
|------|-----|-------|
| Drawing ink | #23282D | Headings on the drawn papers |
| Drawing line | #C9CED4 | Lines of text on the drawn papers |
| Drawing line dark | #A9B0B7 | Figures on the drawn sheet |
| Drawing sky | #BFD9E6 | The photo |
| Drawing hill | #5E7F8F | The photo |
| Drawing hill dark | #33505C | The photo |
| Drawing shadow | #000000 | Under each drawn paper, at 16% |

## Usage Rules

- Blue is for the band and for the one main button on a screen. Nothing else is blue.
- Red is for a file that was not added. Always say it in words too.
- There is one light theme. A dark one has not been designed.

## Contrast Pairings

Reading needs 4.5:1. An icon or an outline needs 3:1.

| Foreground on background | Ratio | Class |
|---|---|---|
| Text #14213D on Background #E3E8EF | 12.97 | reading |
| Text #14213D on Paper #FFFFFF | 15.97 | reading |
| Text #14213D on Bar #CFD8E4 | 11.10 | reading |
| Paper #FFFFFF on Primary #2140D6 | 7.58 | reading |
| Paper #FFFFFF on Primary deep #1730A8 | 10.37 | reading |
| Paper #FFFFFF on Text #14213D | 15.97 | reading |
| Error #9C1F18 on Paper #FFFFFF | 8.00 | reading |
| Primary #2140D6 on Background #E3E8EF | 6.15 | reading |
| Quiet #6D7990 on Background #E3E8EF | 3.56 | large |
| Quiet #6D7990 on Paper #FFFFFF | 4.38 | large |

## CSS Custom Properties

```css
:root {
  /* primary palette */
  --redeckr-primary: #2140D6;
  --redeckr-primary-deep: #1730A8;
  --redeckr-text: #14213D;
  --redeckr-bg: #E3E8EF;
  --redeckr-paper: #FFFFFF;
  --redeckr-bar: #CFD8E4;
  --redeckr-quiet: #6D7990;

  /* semantic */
  --redeckr-error: #9C1F18;
}
```
