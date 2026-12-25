/** Registering the service worker that makes the second visit work offline.
 *
 *  Registration is deliberately the last thing the app does and is never
 *  awaited: the first paint must not wait on it, and a browser without service
 *  workers loses offline support and nothing else. */

/** Set in this tab while the page loads for the second time. */
const LOADED_AGAIN = 'redeckr-loaded-again'

/** Is this the second load of one and the same visit? */
export function loadsAgain(): boolean {
  try {
    return sessionStorage.getItem(LOADED_AGAIN) !== null
  } catch {
    // The browser gives sites no storage. Then the page never loads itself again.
    return false
  }
}

/** Idempotent — the browser ignores a repeat registration of the same script.
 *
 *  Only a build has a worker: it is made from src/sw.js with the versions of the
 *  build's own files in it (vite.config.ts), and the dev server has no such
 *  files. A cached engine there would also hide every edit to it.
 *
 *  `isUnused` says whether nobody has done anything on the page yet. */
export function registerServiceWorker(isUnused: () => boolean): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  void navigator.serviceWorker.register('sw.js').then(() => isolate(isUnused)).catch(() => {
    // Offline support is an enhancement. A failed registration — a private
    // window, a blocked scope — must never surface as an error over the app.
  })
}

/** The converter needs two headers that some hosts cannot send. The worker adds
 *  them, but only to a page that is opened when it is already there. So the
 *  first visit is loaded once more: only when nobody has begun, and only once,
 *  or a browser that never gets the headers would go round in circles. */
async function isolate(isUnused: () => boolean): Promise<void> {
  if (crossOriginIsolated) {
    sessionStorage.removeItem(LOADED_AGAIN)
    return
  }
  if (loadsAgain()) return
  await navigator.serviceWorker.ready
  if (!isUnused()) return
  sessionStorage.setItem(LOADED_AGAIN, 'yes')
  location.reload()
}
