// The page's stream of live updates (/api/events), kept open. The browser reopens one that drops, but gives up for
// good when reopening gets an error instead, as from the proxy while Nocha restarts: then it's opened again
// here, waiting longer each time, and at once when there's reason to think Nocha answers. Browser only.

export const RETRY_MS = 1000
export const RETRY_MAX_MS = 60_000

export function liveEvents(
  url: string,
  on: {
    space?: (id: string) => void
    message: () => void
    /** The server's build, sent first on each stream. */
    build: (id: string) => void
    /** Open again after a gap: what changed meanwhile wasn't told. */
    back: () => void
  },
) {
  let events: EventSource
  let timer: ReturnType<typeof setTimeout> | undefined
  let wait = RETRY_MS
  let opened = false
  const connect = () => {
    clearTimeout(timer)
    timer = undefined
    const es = (events = new EventSource(url))
    es.onmessage = on.message
    if (on.space) es.addEventListener('space', (e) => on.space?.((e as MessageEvent<string>).data))
    es.addEventListener('build', (e) => on.build((e as MessageEvent<string>).data))
    es.onopen = () => {
      wait = RETRY_MS
      if (opened) on.back()
      opened = true
    }
    es.onerror = () => {
      // Only dropped: the browser is on it.
      if (es.readyState !== EventSource.CLOSED || timer !== undefined) return
      timer = setTimeout(connect, wait)
      wait = Math.min(wait * 2, RETRY_MAX_MS)
    }
  }
  connect()
  return {
    /** Now, if it was waiting to try again. */
    retry: () => {
      if (timer === undefined) return
      wait = RETRY_MS
      connect()
    },
    stop: () => {
      clearTimeout(timer)
      timer = undefined
      events.close()
    },
  }
}
