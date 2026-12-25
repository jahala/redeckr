// Photograph every screen of the app at the sizes people use.
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'

process.env.VITE_COUNT = 'http://a-token@counter.test'
const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(`${root}pictures`, { recursive: true })
const server = await createServer({ root, server: { port: 0 }, logLevel: 'warn' })
await server.listen()
const browser = await chromium.launch()
const sizes = { desktop: [1440, 900], laptop: [1280, 720], wide: [1920, 1080], tablet: [820, 1180], phone: [390, 844], small: [320, 568] }
const pack = ['corpus/letter.docx', 'fixtures/photo.jpg', 'corpus/budget.xlsx', 'corpus/deck.pptx', 'fixtures/logo.png']
try {
  for (const [name, [width, height]] of Object.entries(sizes)) {
    const touch = ['tablet', 'phone', 'small'].includes(name)
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' })
    const shot = (/** @type {string} */ what, fullPage = false) => page.screenshot({ path: `${root}pictures/${name}-${what}.png`, fullPage })
    await page.goto(server.resolvedUrls?.local[0] ?? '')
    await page.waitForFunction(() => document.body.dataset.phase === 'empty')
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(500)
    await shot('1-first')
    await shot('2-whole', true)
    if (name === 'wide') continue
    await page.setInputFiles('#file-input', pack.map((file) => `${root}tests/${file}`))
    await page.waitForFunction(() => document.body.dataset.phase === 'ready' && document.querySelector('.thumb-box.pending') === null, null, { timeout: 240_000 })
    await shot('3-board')
    await shot('4-board-whole', true)
    await page.locator('.larger').first().click()
    await page.waitForSelector('[data-drawn=large]')
    await shot('5-large')
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(800)
    await shot('6-large-photo')
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
