/** The font for answers in a form that pdf-lib cannot write by itself. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { addFiles, droppedFile, exportedPdf, openApp, refusals, settled, startApp, underServiceWorker, type ServedApp } from './app-harness'
import { filledForm, lettersOn, textField } from './form-files'

let app: ServedApp

beforeAll(async () => {
  app = await startApp({ engine: false })
}, 120_000)

afterAll(async () => {
  await app?.stop()
})

const fonts = () => app.served().filter(({ path }) => path.startsWith('/lazy/NotoSans')).length
const formWith = async (answer: string) => (
  droppedFile('form.pdf', await filledForm((form, page) => { textField(form, page, answer) })))

it('is fetched for the first form that needs it, and not before', async () => {
  const page = await openApp(await app.browser.newContext(), app.origin)
  await underServiceWorker(page)
  await addFiles(page, [await formWith('Runa Hansen')])
  expect(await lettersOn(await exportedPdf(page))).toContain('Runa Hansen')
  expect(fonts()).toBe(0)

  await settled(page)
  await addFiles(page, [await formWith('Łódź')])
  expect(await lettersOn(await exportedPdf(page), 2)).toContain('Łódź')
  expect(fonts()).toBe(1)
})

it('is asked for again when there was no network', async () => {
  const context = await app.browser.newContext()
  const page = await openApp(context, app.origin)
  await underServiceWorker(page)
  await addFiles(page, [await formWith('Łódź')])
  await context.setOffline(true)
  await page.click('#export')
  await settled(page)
  expect(await refusals(page)).toEqual([expect.stringMatching(/letters for a form field.*check your connection/i)])
  await context.setOffline(false)
  expect(await lettersOn(await exportedPdf(page))).toContain('Łódź')
})
