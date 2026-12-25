/** Counting visits, on a site that was built with a counter (VITE_COUNT).
 *
 *  One message for each time the page is opened, without cookies and without
 *  storage. It says which page, which site led there, and when. It never says
 *  anything about files: this module is not given any. tests/count.spec.ts reads
 *  the message on the wire. */
import { loadsAgain } from './offline'

export interface Visit {
  /** The address of the page. */
  readonly address: string
  /** The page that led here, or nothing. */
  readonly referrer: string
  readonly time: string
}

/** The message, in the form that cfx-analytics reads. Of both addresses it keeps
 *  what says where, and leaves out what was asked there. */
export function message({ address, referrer, time }: Visit, token: string): string {
  const { origin, pathname, host } = new URL(address)
  return JSON.stringify({
    api_key: token,
    sent_at: time,
    batch: [{
      event: '$pageview',
      timestamp: time,
      properties: {
        distinct_id: '$posthog_cookieless',
        $cookieless_mode: true,
        $current_url: origin + pathname,
        $host: host,
        $referrer: referrer === '' ? '$direct' : new URL(referrer).origin,
      },
    }],
  })
}

/** Count this visit, and say on the page that visits are counted. Nobody who
 *  asks not to be tracked is counted. Call it before the service worker is
 *  registered, which may load the page once more. */
export function countVisit(footer: HTMLElement): void {
  if (!import.meta.env.VITE_COUNT) return
  const counter = new URL(import.meta.env.VITE_COUNT)
  const note = document.createElement('span')
  note.className = 'counted'
  note.textContent = 'Visits are counted without cookies, in the EU'
  footer.lastElementChild?.before(note)

  const asksNotTo = navigator.doNotTrack === '1' || Reflect.get(navigator, 'globalPrivacyControl') === true
  if (asksNotTo || loadsAgain()) return
  const visit = { address: location.href, referrer: document.referrer, time: new Date().toISOString() }
  // A visit that cannot be counted, as when offline, is not worth a word.
  fetch(`${counter.protocol}//${counter.host}/i/v0/e/`, {
    method: 'POST',
    keepalive: true,
    credentials: 'omit',
    body: message(visit, counter.username),
  }).catch(() => {})
}
