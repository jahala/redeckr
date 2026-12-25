# Brand Typography: reDeckr

One face for everything: Schibsted Grotesk, under the SIL Open Font License. The file is cut down to the letters the app needs, 28,012 bytes.

## Font Families

| Role | Font Family | Weight | Style | Synthesis |
|------|------------|--------|-------|-----------|
| Heading | Schibsted Grotesk | 800 | normal | off |
| Body | Schibsted Grotesk | 400, 700 | normal | off |
| Stand-in | Schibsted stand-in | 400, 700, 800 | normal | off |

## Weight Scale

| Weight Name | Numeric | Usage |
|-------------|---------|-------|
| Regular | 400 | Text, file names |
| Bold | 700 | Buttons, what a message is about |
| ExtraBold | 800 | The name reDeckr, headings, page numbers |

## Type Scale

| Level | Size | Line Height | Weight | Use |
|-------|------|------------|--------|-----|
| h1 | clamp(2.5rem, 6.3vw, 5.75rem) | 0.96 | 800 | The promise on the first screen, letter spacing -0.035em |
| h2 | 1.3125rem | 1.3 | 800 | Heading of a message |
| lead | 1.3125rem | 1.45 | 400 | The sentence under the promise, the button on the band |
| body | 1.125rem | 1.5 | 400 | Buttons, messages, page numbers |
| small | 1rem | 1.3 | 400 | File names, the line at the bottom |

The name reDeckr is 1.6875rem beside a mark of 36px, letter spacing -0.035em.

## Font Loading

The face is served by the app itself, after the first paint. Nothing comes from another site. Until it arrives, Arial is stretched to the same widths, so nothing moves:

```css
@font-face{font-family:"Schibsted stand-in";font-weight:400 600;src:local("Arial");size-adjust:102.8%;ascent-override:95%;descent-override:25.1%;line-gap-override:0%}
@font-face{font-family:"Schibsted stand-in";font-weight:700 900;src:local("Arial Bold"),local("Arial");size-adjust:102.6%;ascent-override:95.2%;descent-override:25.1%;line-gap-override:0%}
```

## Fallback Stacks

```css
--font-heading: 'Schibsted Grotesk', 'Schibsted stand-in', system-ui, sans-serif;
--font-body: 'Schibsted Grotesk', 'Schibsted stand-in', system-ui, sans-serif;
```
