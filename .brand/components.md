# Surface & Motion: reDeckr

## Radius Scale

| Token | Value | Usage |
|-------|-------|-------|
| radius-paper | 2px | Pages, the bar under a page, the band |
| radius-button | 8px | Buttons and messages |

Paper is square and buttons are round, so a name in its bar never looks like a button.

## Border Strokes

| Token | Value | Usage |
|-------|-------|-------|
| stroke-emphasis | 2px | The second button, the message about files that were not added |
| stroke-rule | 4px | Round a page held with the keyboard |

## Shadow Recipes

| Token | Value | Usage |
|-------|-------|-------|
| shadow-rest | `0 1px 2px #14213d33, 0 3px 10px #14213d1f` | A page |
| shadow-lift | `0 2px 4px #14213d40, 0 10px 24px #14213d38` | A page under the pointer or being moved, the undo bar |

## Motion Tokens

| Token | Value | Usage |
|-------|-------|-------|
| dur-micro | 0.12s | The shadow of a page |

Nothing else moves, except progress. With `prefers-reduced-motion: reduce` nothing moves at all.

## Component Conventions

| Component | Convention |
|-----------|------------|
| The band | One flat blue strip, straight, edge to edge. It holds the pile and the first button. It is also progress (its lower 10px fill), the place a page lands (a short upright band) and the news that the PDF is saved |
| Under each page | A bar as wide as the page, 6px below it, with the file name and, for a file of several pages, "2/4". Below it, with no background: earlier, the page's number, later; then rotate and remove at the right. The first and last icon line up with the words in the bar |
| Large view sign | A magnifier in the top right corner of every page, always in sight: 32px Paper with a 1px Quiet outline and radius-button, in a 44px place to press |
| Large view | The page alone on Text, as large as the window allows, with its number and file name under it between two arrows. It opens and closes without motion |
| Button (primary) | Primary fill, Paper text, radius-button, weight 700. On the band it is Paper with Text |
| Button (secondary) | 2px Quiet outline |
| Button that cannot be used now | Quiet, and nothing happens under the pointer |
| Focus state | 3px solid Text outline, 2px offset. Paper instead of Text on blue, on the undo bar and in the large view |
