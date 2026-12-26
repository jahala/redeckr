/** Counting visits and what is done in them, on a site that was built with a
 *  counter (VITE_COUNT).
 *
 *  A message goes out when the page is opened, when it has been in sight for a
 *  while, when files were added and when a PDF was saved, without cookies and
 *  without storage. It says which of these it was, which page, and when, and the
 *  first one says which site led there. It never says anything about files, not even how many: this
 *  module is not given any. tests/count.spec.ts reads the messages on the wire. */
import { loadsAgain } from './offline'

/** What is told, by the name it has at the counter. */
export type Happening = '$pageview' | 'time_on_page' | 'files_added' | 'pdf_saved'

/** For how long the page has been in sight when that is told, in seconds. */
const TOLD_AFTER = [10, 60, 300]

export interface Visit {
  /** The address of the page. */
  readonly address: string
  /** The page that led here, or nothing. */
  readonly referrer: string
}

/** The message, in the form that cfx-analytics reads. Of both addresses it keeps
 *  what says where, and leaves out what was asked there. */
export function message(
  { address, referrer }: Visit,
  token: string,
  time: string,
  event: Happening,
  seconds?: number,
): string {
  const { origin, pathname, host } = new URL(address)
  return JSON.stringify({
    api_key: token,
    sent_at: time,
    batch: [{
      event,
      timestamp: time,
      properties: {
        distinct_id: '$posthog_cookieless',
        $cookieless_mode: true,
        $current_url: origin + pathname,
        $host: host,
        ...(event === '$pageview' ? { $referrer: referrer === '' ? '$direct' : new URL(referrer).origin } : {}),
        ...(seconds === undefined ? {} : { seconds }),
      },
    }],
  })
}

/** Call `reached` each time the page has been in sight for so many seconds. The
 *  time in which another tab or program is in front does not count. */
function watchTime(reached: (seconds: number) => void): void {
  let next = 0
  let seen = 0
  let since = 0
  let timer = 0
  const go = (): void => {
    const goal = TOLD_AFTER[next]
    if (goal === undefined) return
    since = performance.now()
    timer = window.setTimeout(() => {
      seen = goal * 1000
      next += 1
      reached(goal)
      go()
    }, goal * 1000 - seen)
  }
  document.addEventListener('visibilitychange', () => {
    window.clearTimeout(timer)
    if (document.visibilityState === 'visible') go()
    else seen += performance.now() - since
  })
  if (document.visibilityState === 'visible') go()
}

/** Count this visit, and say on the page what is counted. The answer is what to
 *  call when something else happens that is counted. Nobody who asks not to be
 *  tracked is counted. Call it before the service worker is registered, which
 *  may load the page once more. */
export function countVisit(about: HTMLElement): (what: 'files_added' | 'pdf_saved') => void {
  if (!import.meta.env.VITE_COUNT) return () => {}
  const counter = new URL(import.meta.env.VITE_COUNT)
  about.append(' We count visits, time on the page, files added and PDFs saved, without cookies. We never see your files.')

  if (navigator.doNotTrack === '1' || Reflect.get(navigator, 'globalPrivacyControl') === true) return () => {}
  const visit = { address: location.href, referrer: document.referrer }
  const tell = (what: Happening, seconds?: number): void => {
    // What cannot be counted, as when offline, is not worth a word.
    fetch(`${counter.protocol}//${counter.host}/i/v0/e/`, {
      method: 'POST',
      keepalive: true,
      credentials: 'omit',
      body: message(visit, counter.username, new Date().toISOString(), what, seconds),
    }).catch(() => {})
  }
  if (!loadsAgain()) tell('$pageview')
  watchTime((seconds) => tell('time_on_page', seconds))
  return tell
}
