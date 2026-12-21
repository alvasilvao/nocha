// When an open page reloads after a live update (routes/__root.tsx). In view: everything, once changes
// pause for a moment. Hidden (another tab, a minimized window): only the side panel, for the unread
// count in the tab's title and on the app's icon, and not often; back in view, the page reloads it all.

const PAUSE_MS = 300
export const HIDDEN_MS = 30_000

export function liveRefresh(o: { all: () => void; sidebar: () => void; hidden: () => boolean }) {
  let soon: ReturnType<typeof setTimeout> | undefined
  let later: ReturnType<typeof setTimeout> | undefined
  /** Everything, in a moment. */
  const refresh = () => {
    clearTimeout(soon)
    clearTimeout(later)
    later = undefined
    soon = setTimeout(o.all, PAUSE_MS)
  }
  return {
    refresh,
    /** Something changed on the server. */
    changed() {
      if (!o.hidden()) return refresh()
      later ??= setTimeout(() => {
        later = undefined
        o.sidebar()
      }, HIDDEN_MS)
    },
    stop() {
      clearTimeout(soon)
      clearTimeout(later)
    },
  }
}
