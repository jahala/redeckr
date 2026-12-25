import address from './SchibstedGrotesk-s.woff2?url'

/** Fetch the app's typeface once the page has been painted, so that nobody waits
 *  for it. Until then the page is set in a stand-in of the same widths
 *  (src/ui/app.css). If it does not arrive, the stand-in stays. */
export function loadFont(): void {
  new PerformanceObserver((painted, observer) => {
    if (painted.getEntriesByName('first-contentful-paint').length === 0) return
    observer.disconnect()
    const font = new FontFace('Schibsted Grotesk', `url(${address})`, { weight: '400 900' })
    font.load().then((face) => document.fonts.add(face), () => {})
  }).observe({ type: 'paint', buffered: true })
}
