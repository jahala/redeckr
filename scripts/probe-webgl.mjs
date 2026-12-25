import { firefox, webkit } from 'playwright'
const probe = async (name, type, options) => {
  try {
    const browser = await type.launch(options)
    const page = await browser.newPage()
    const got = await page.evaluate(async () => {
      const look = (c) => { const g = c.getContext('webgl'); return g ? g.getParameter(g.VERSION) : null }
      const source = `onmessage=()=>{const g=new OffscreenCanvas(1,1).getContext('webgl');postMessage(g?g.getParameter(g.VERSION):null)}`
      const worker = new Worker(URL.createObjectURL(new Blob([source])))
      const inWorker = await new Promise((r) => { worker.onmessage = (e) => r(e.data); worker.onerror = (e) => r('error ' + e.message); worker.postMessage(1) })
      return { page: look(document.createElement('canvas')), inWorker }
    })
    console.log('PROBE', name, JSON.stringify(got))
    await browser.close()
  } catch (error) { console.log('PROBE', name, 'failed', error.message.slice(0, 300)) }
}
const headless = process.argv[2] === 'headless'
await probe(`firefox headless=${headless}`, firefox, { headless })
await probe(`firefox headless=${headless} forced`, firefox, { headless, firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false } })
await probe(`webkit headless=${headless}`, webkit, { headless })
