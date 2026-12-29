// A page that takes a moment to load opens all the same: its header and a placeholder (components/PageShell.tsx),
// over the page being left, which stays as it is underneath until the new one is here. A page that's ready
// within SHELL_MS (already loaded, a copy this device saved, a quick answer) opens without it.
//
// Not the router's own pendingComponent: that one comes in without the phone's slide, and the slide then plays
// when the data arrives. Here the shell slides in, and the page takes its place where it is.
import { useRouterState } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { samePage } from '#/lib/page-top'
import { slidNow, slideTypes } from '#/lib/page-transition'
import type { PageChange, SlideType } from '#/lib/page-transition'

/** How long a page has to load before its shell opens. */
export const SHELL_MS = 100
/** How long the page keeps the class its text fades in with, once it's here (styles.css .after-shell). */
const FADE_MS = 400

/** `over`: the page underneath, by its router match. Once another is on screen, the shell isn't. */
export type PageShell = { pathname: string; side: boolean; over: string }

let shell: PageShell | null = null
const listeners = new Set<() => void>()
const set = (next: PageShell | null) => {
  if (next === shell) return
  shell = next
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** The shell on screen, if any; and whether the page on screen has just taken a shell's place. */
export function usePageShell(): { shell: PageShell | null; landed: boolean } {
  const now = useSyncExternalStore(subscribe, () => shell, () => null)
  // From the matches, so it goes in the same render as the new page comes.
  const over = useRouterState({ select: (s) => s.matches.at(-1)?.id })
  const up = !!now && now.over === over
  return { shell: up ? now : null, landed: !!now && !up }
}

/** The path of the shell on screen, if any, for what isn't drawn by React (a swipe). */
export const shellPath = (router: AnyRouter) => (shell && shell.over === router.state.matches.at(-1)?.id ? shell.pathname : null)

/** Call once with the router, in the browser. */
export function startPageShell(router: AnyRouter) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let fade: ReturnType<typeof setTimeout> | undefined
  // Where the navigation under way goes, and since when: a redirect goes on with the same wait.
  let going: PageChange | null = null
  let since = 0
  const onScreen = () => router.state.matches.at(-1)?.id
  const up = () => !!shell && shell.over === onScreen()

  const show = () => {
    const over = onScreen()
    if (going && over) set({ pathname: going.toLocation.pathname, side: !!(going.toLocation.search as { side?: string }).side, over })
  }

  const open = () => {
    if (!going) return
    const types = slideTypes(going)
    slidNow(true)
    slide(types, () => {
      // Loaded while the browser took its picture of the page being left: there's nothing to stand in for.
      if (!going) return false
      show()
      return true
    })
  }

  router.subscribe('onBeforeNavigate', (e: PageChange) => {
    clearTimeout(timer)
    if (!e.fromLocation) return
    // Back to the page underneath, or that page loading again.
    if (samePage(e.fromLocation.pathname, e.toLocation.pathname)) {
      going = null
      slidNow(false)
      if (up()) slide(slideTypes({ ...e, fromLocation: { ...e.fromLocation, pathname: shell!.pathname } }) && ['back'], () => (set(null), true))
      return
    }
    if (!going) since = Date.now()
    going = e
    // Home is there already.
    if (e.toLocation.pathname === '/') return
    if (up()) return show()
    clearTimeout(fade)
    set(null)
    timer = setTimeout(open, Math.max(0, since + SHELL_MS - Date.now()))
  })
  router.subscribe('onResolved', () => {
    clearTimeout(timer)
    going = null
    slidNow(false)
    if (!shell) return
    clearTimeout(fade)
    fade = setTimeout(() => set(null), FADE_MS)
  })
}

/** Runs `change` in the phone's slide, where there's one to play. `change` says whether it changed anything. */
function slide(types: SlideType[] | false, change: () => boolean) {
  if (!types || typeof document.startViewTransition !== 'function' || !window.CSS?.supports?.('selector(:active-view-transition-type(a))')) {
    flushSync(change)
    return
  }
  const move = document.startViewTransition({ update: () => void (flushSync(change) || move.skipTransition()), types })
  // Skipped (another began, the app went to the back): the page is as it should be all the same.
  move.ready.catch(() => {})
  move.finished.catch(() => {})
}
