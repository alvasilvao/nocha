import { LEGACY_SPACE, SPACE } from '#/lib/space'
import { HeadContent, Outlet, Scripts, createRootRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { PaletteContext } from '#/components/AgentIcon'
import { Rail, TabBar, isTabPage, sectionOf } from '#/components/NavRail'
import { didExplore } from '#/functions/welcome'
import { ChannelList } from '#/components/ChannelList'
import { HuesContext } from '#/components/IconTile'
import { Toaster } from '#/components/ui/sonner'
import { KeptChanges } from '#/components/KeptChanges'
import { QuoteSelection } from '#/components/QuoteSelection'
import { QuickSwitcher } from '#/components/QuickSwitcher'
import { AskHost } from '#/components/Ask'
import { Tooltips } from '#/components/Tooltips'
import { SectionDialogs } from '#/components/SectionDialogs'
import { FolderPickerHost } from '#/components/FolderPicker'
import { getSettings } from '#/functions/settings'
import { ThreadSidePane } from '#/components/ThreadSidePane'
import { getThread } from '#/functions/threads'
import { setDailyFormat } from '#/lib/daily-name'
import { sideThread } from '#/lib/ask-note'
import { NEW_THREAD } from '#/lib/channel-link'
import { getSidebar } from '#/functions/sidebar'
import { getNote, getNotesTree, getTagged, makeToday } from '#/functions/notes'
import { changeNotes } from '#/lib/tree-changes'
import type { TreeAnswer } from '#/functions/notes'
import { NoteSidePane } from '#/components/NoteSidePane'
import { TagSide } from '#/components/TagSide'
import { TodoSide } from '#/components/TodoSide'
import { getCalendarTodo } from '#/functions/calendar'
import { PaneTopLine } from '#/components/PaneTop'
import { usePageShell } from '#/lib/page-shell'
import { PageShell } from '#/components/PageShell'
import { NavProgress } from '#/components/NavProgress'
import { ConnectionProvider } from '#/components/ConnectionProvider'
import { RouteError } from '#/components/RouteError'
import { toast } from 'sonner'
import { sendNoteDrafts } from '#/lib/unsent-notes'
import { onReachable, startOfflineWatch } from '#/lib/offline'
import { fetchNewBuild } from '#/lib/new-build'
import { isFileSide } from '#/lib/note-files'
import { sideTag } from '#/lib/tags'
import { sideTodo } from '#/lib/todo-side'
import { watchPastes } from '#/lib/pasted'
import { aside } from '#/lib/server-fetch'
import { liveEvents } from '#/lib/live-events'
import { liveRefresh, notAgents, trackReloads } from '#/lib/live-refresh'
import { flush as flushOutbox, setOutboxRefresh } from '#/lib/outbox'
import { failed } from '#/lib/notice'
import { isUnavailable } from '#/lib/errors'
import { redirectWhenSignedOut } from '#/lib/signed-out'
import { measureLive, startPerfLog } from '#/lib/perf'
import { loadNoteEditor } from '#/lib/note-editor'
import { whenQuiet } from '#/lib/when-quiet'
import { readStartedAt, registerWorker, setBadge, syncPush, takePendingOpen } from '#/lib/push'
import { useKeyboardSettle } from '#/hooks/use-keyboard-settle'
import { useEdgeSwipeBack } from '#/hooks/use-edge-swipe-back'
import { useEscClearsToasts } from '#/hooks/use-esc-clears-toasts'
import { setSavedUrls } from '#/lib/read-later'
import { reset } from '#/lib/swipe'
import { useTabSwipe } from '#/hooks/use-tab-swipe'
import { useInAppLinks } from '#/hooks/use-in-app-links'
import { usePageHead } from '#/hooks/use-page-head'
import { homeToTop, usePaneKey } from '#/lib/page-top'
import { useWikilinkClicks } from '#/hooks/use-open-note'
import { setTabOrder, trackHistory, useShownPathname } from '#/lib/page-transition'
import { DEFAULT_SETTINGS, shownTabsOf, themeColorMeta } from '#/lib/settings'
import { PARTS } from '#/styles'
import { cn } from '#/lib/utils'
import { BUILD, hasUnsavedDraft } from '#/lib/build'
import appCss from '../styles.css?url'
import textFont from '@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2?url'
import { iconUrl } from '#/lib/icon-version'

// The notes tree this page holds (the root loader): sent again only when it changed.
let heldTree: TreeAnswer | undefined
// The layout's data on screen: what a part of it that gets no answer (offline, Nocha restarting) stays
// as, so the app never gives way to an error because one request failed.
let heldRoot: RootData | undefined
type RootData = Awaited<ReturnType<typeof getSidebar>> & {
  settings: Awaited<ReturnType<typeof getSettings>>
  notesTree: TreeAnswer
  /** away: Nocha didn't answer, and the note isn't kept on this device. */
  side: { slug: string; note: Awaited<ReturnType<typeof getNote>>; away?: true; tag?: Awaited<ReturnType<typeof getTagged>>; thread?: Awaited<ReturnType<typeof getThread>>; todo?: Awaited<ReturnType<typeof getCalendarTodo>> } | null
}

export const Route = createRootRoute({
  // ?side=<note slug>, on any page: that note in the pane beside it (components/NoteSidePane.tsx).
  // ?side=file:<path>: a picture, a PDF or another file there instead (lib/note-files.ts).
  // ?side=thread:<post id>, or thread:new: a thread there, about the page's note, or a linked message's (components/ThreadSidePane.tsx).
  // ?side=tag:<tag>: a tag's notes there (components/TagSide.tsx).
  // ?side=todo:<line>:<note>: a to-do there (components/TodoSide.tsx).
  // ?side=<slug>#<line>: at that line (a heading, or ^ and a block id), as a [[Note#^k3f9a]] link says.
  validateSearch: (s: Record<string, unknown>): { side?: string } =>
    typeof s.side === 'string' && s.side ? { side: s.side } : {},
  loaderDeps: ({ search }) => ({ side: search.side?.split('#')[0] }),
  loader: async ({ deps }): Promise<RootData> => {
    // The notes tree (every folder's and note's name) is used on every page: links, ⌘K, the explorer. In the browser the page keeps the one it
    // has and Nocha sends it again only when it changed (functions/notes.ts getNotesTree).
    const held = typeof window === 'undefined' ? undefined : heldTree
    const was = typeof window === 'undefined' ? undefined : heldRoot
    const or = async <T,>(asked: Promise<T>, kept: T | undefined) => {
      try {
        return await asked
      } catch (e) {
        if (kept === undefined || !isUnavailable(e)) throw e
        return kept
      }
    }
    const [sidebar, settings, answer, side] = await Promise.all([
      or<Awaited<ReturnType<typeof getSidebar>>>(getSidebar(), was),
      or(getSettings(), was?.settings),
      // Its address has the hash in it, so after a change there may be no copy of it offline.
      or(getNotesTree({ data: { have: held?.hash || undefined, first: typeof window === 'undefined', changes: true } }), was?.notesTree),
      deps.side && isFileSide(deps.side)
        ? { slug: deps.side, note: null }
        : deps.side && typeof sideThread(deps.side) === 'number'
        ? or<RootData['side']>(
            getThread({ data: sideThread(deps.side) as number }).then((thread) => ({ slug: deps.side!, note: null, thread })),
            was && (was.side?.slug === deps.side ? was.side : { slug: deps.side, note: null, away: true }),
          )
        : deps.side && sideThread(deps.side)
        ? { slug: deps.side, note: null }
        : deps.side && sideTag(deps.side) !== null
        ? or<RootData['side']>(
            getTagged({ data: { tag: sideTag(deps.side)! } }).then((tag) => ({ slug: deps.side!, note: null, tag })),
            was && (was.side?.slug === deps.side ? was.side : { slug: deps.side, note: null, away: true }),
          )
        : deps.side && sideTodo(deps.side)
        ? or<RootData['side']>(
            getCalendarTodo({ data: sideTodo(deps.side)! }).then((todo) => ({ slug: deps.side!, note: null, todo })),
            was && (was.side?.slug === deps.side ? was.side : { slug: deps.side, note: null, away: true }),
          )
        : deps.side
        ? or<RootData['side']>(
            getNote({ data: deps.side }).then((note) => ({ slug: deps.side!, note })),
            was && (was.side?.slug === deps.side ? was.side : { slug: deps.side, note: null, away: true }),
          )
        : null,
    ])
    // The same tree: the one held (the same object, so nothing showing it draws again), with the
    // notes' version as it is now.
    let notesTree = answer as TreeAnswer
    if ('same' in answer && held) notesTree = held.version === answer.version ? held : { ...held, version: answer.version }
    // Changed: only the notes added or gone came, and go into the ones held.
    else if ('change' in answer && held) {
      const { change, ...rest } = answer
      notesTree = { ...rest, notes: changeNotes(held.notes, change) }
    }
    if (typeof window !== 'undefined') heldTree = notesTree
    return { ...sidebar, settings, notesTree, side }
  },
  head: ({ loaderData }) => ({
    meta: [
      { charSet: 'utf-8' },
      // Which build this page is (lib/build.ts).
      { name: 'nocha-build', content: BUILD },
      { name: 'nocha-space', content: SPACE },
      { name: 'nocha-legacy', content: LEGACY_SPACE ? '1' : '0' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover' },
      ...themeColorMeta(loaderData?.settings ?? DEFAULT_SETTINGS),
      // Added to the Home Screen, it opens as its own full-screen app (no Safari bars, and the
      // Nocha's own swipe back: hooks/use-edge-swipe-back.ts).
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'Nocha' },
      { title: loaderData?.totalUnread ? `Nocha (${loaderData.totalUnread})` : 'Nocha' },
    ],
    links: [
      // The text's font, asked for with the page: found only through the stylesheet it came after the first paint,
      // and a reload drew the text twice, in the device's font and then in this one.
      { rel: 'preload', as: 'font', type: 'font/woff2', href: textFont, crossOrigin: 'anonymous' },
      { rel: 'stylesheet', href: appCss },
      // Makes it an installable app (needed for push notifications on an iPhone).
      { rel: 'manifest', href: '/manifest.webmanifest' },
      ...iconLinks(loaderData?.settings.palette ?? DEFAULT_SETTINGS.palette, !!loaderData?.totalUnread),
    ],
  }),
  shellComponent: RootDocument,
  component: Layout,
  // Even the layout couldn't load (Nocha restarting, and nothing kept on this device): the whole screen.
  errorComponent: (props) => <RouteError {...props} full />,
})

/** A tapped notification may be opening its page as the app comes into view: a reload for a new build waits this long. */
const RELOAD_WAIT_MS = 1500
/** After the app comes into view, when to look again for a tapped notification's link. */
const PENDING_RETRY_MS = [300, 800, 1500, 3000, 5000]

/** Tab icon and Home Screen icon in the palette's colours; the tab one gets a dot while there are unread
 *  messages. Drawn by scripts/make-icons.mjs into public/icons/. */
function iconLinks(palette: string, unread: boolean) {
  return [
    { rel: 'icon', type: 'image/svg+xml', href: iconUrl(`/icons/icon-${palette}${unread ? '-dot' : ''}.svg`) },
    { rel: 'apple-touch-icon', href: iconUrl(`/icons/apple-touch-${palette}.png`) },
  ]
}

function RootDocument({ children }: { children: React.ReactNode }) {
  // Style, palette and mode come from the server with the page, so it never flashes the wrong theme.
  const { style, palette, mode } = Route.useLoaderData({ select: (d) => d.settings }) ?? DEFAULT_SETTINGS
  return (
    <html lang="en" data-style={style} data-palette={palette} data-mode={mode}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function Layout() {
  const data = Route.useLoaderData()
  // Before anything under it names a note. (?.: an offline copy from before it was sent.)
  setDailyFormat(data.dailyNaming?.format)
  useEffect(() => void (heldRoot = data), [data])
  // `sections`: none in a copy kept offline from before there were any.
  const { channels, stars, sections = [], sectionOrder, totalUnread, threads, reminders, drafts, todo, readLater, settings, notesTree, side, newNotes, anyNotesNews, runner, setup, update, recent } = data
  // Learn the shortcuts, in Finish setting up, ticks each as it's used (components/LookAround.tsx).
  const usedKey = (what: 'jump' | 'letters') => {
    if (setup.left.includes('keys') && !setup.did.includes(what)) void didExplore({ data: what, fetch: aside }).catch(() => {})
  }
  // The line the side note opens at (?side=<slug>#<line>), if any.
  const sideRef = Route.useSearch({ select: (q) => (q.side?.includes('#') ? q.side.slice(q.side.indexOf('#') + 1) : undefined) })
  const ui = PARTS[settings.style]
  const shownPathname = useShownPathname()
  // A page still loading, its header and a placeholder over the one being left (lib/page-shell.ts): the tabs are its own already.
  const { shell, landed } = usePageShell()
  const pathname = shell?.pathname ?? shownPathname
  // On a phone the side panel (channels and notes) is the page at Home.
  const atHome = shownPathname === '/'
  const counts = { unread: totalUnread, todo: todo.open, later: readLater.open }
  // The tabs and their order (Settings → Appearance): the rail and the tab bar show it, a sideways swipe follows it.
  // Agents only with something to run jobs (nocha.toml's `reply`).
  const tabOrder = useMemo(() => shownTabsOf(settings).map((t) => t.path).filter((p) => runner !== false || p !== '/agents'), [settings, runner])
  setTabOrder(tabOrder)
  // Each channel's avatar tint, for every IconTile below (components/IconTile.tsx).
  const hues = useMemo(() => new Map(channels.map((c) => [c.id, c.hue])), [channels])
  const router = useRouter()
  // The tree that came with the page: kept, so the next page change doesn't fetch it again. A big
  // vault's page came without it (TREE_WITH_PAGE): fetched now, after the page shows.
  useEffect(() => {
    heldTree = notesTree
    if (notesTree.partial) void router.invalidate()
  }, [notesTree, router])

  // Back (the ‹ arrow, the edge swipe) needs to know what came before in history.
  useEffect(() => trackHistory(router), [router])
  // A device signed in with a passkey whose session ended: to /login rather than errors (lib/signed-out.ts).
  useEffect(() => redirectWhenSignedOut(), [])
  // What's pasted isn't what's written: the Activity page tells them apart.
  useEffect(watchPastes, [])
  // iOS can leave the page shifted, or too short, once the keyboard or its in-app browser is gone.
  const shellRef = useRef<HTMLDivElement>(null)
  useKeyboardSettle(shellRef)
  // The Home Screen app's swipe back, from the left edge of a page.
  const homeRef = useRef<HTMLElement>(null)
  const pageRef = useRef<HTMLElement>(null)
  useEdgeSwipeBack(pageRef, homeRef)
  useEscClearsToasts()
  // Phone: swipe sideways on a tab page for the tab beside it.
  useTabSwipe(homeRef, pageRef)
  // A swipe (back, or between tabs) leaves the page moved; put it back in the frame the page
  // changes (To-do to Read later swaps no panel, so not only when atHome does).
  useLayoutEffect(() => reset(homeRef.current, pageRef.current), [pathname])
  // Phone: Home opens at its top the next time, in Safari too.
  useLayoutEffect(() => {
    if (!atHome) homeToTop(homeRef.current)
  }, [atHome])
  // A note beside the page has its header level with the page's, and as high (components/PaneTop.tsx).
  const paneRef = useRef<HTMLDivElement>(null)
  const paneKey = usePaneKey()
  const pageHead = usePageHead(paneRef, !!side, paneKey)
  // In the Home Screen app, other sites open in the in-app browser sheet, not in Safari.
  useInAppLinks()
  // A link's menu says Save to Read later or Remove, wherever it is.
  useEffect(() => setSavedUrls(readLater.urls ?? []), [readLater.urls])
  // [[Links]] in posts and threads open their note (and make it, if it isn't there yet).
  useWikilinkClicks()

  // Today's note is there from the first look at Nocha each day.
  useEffect(() => {
    let day = ''
    const look = () => {
      const now = new Date().toDateString()
      if (document.visibilityState !== 'visible' || day === now) return
      day = now
      void makeToday({ fetch: aside }).then(
        ({ id }) => id && void router.invalidate(),
        () => (day = ''), // offline: next time
      )
    }
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [router])

  // Opened by a tapped notification: it's read.
  useEffect(readStartedAt, [])
  // Push notifications (lib/push.ts): the service worker that shows them, and a tapped one
  // opening its message here, without reloading the app.
  // On an iPhone the worker's message can be lost (the page was frozen) or the app opens at /, so
  // the page also collects the tapped link (takePendingOpen) when it starts and comes back into view.
  // The app can come into view before the worker has saved the link (an iPhone brings it up first,
  // then wakes the worker), so the page looks again for a few seconds after.
  useEffect(() => {
    void registerWorker().then(syncPush)
    if (!('serviceWorker' in navigator)) return
    // The same link from two of these within a few seconds (the saved one, then the message): once.
    let last = { path: '', at: 0 }
    const open = async (replace: boolean, fallback?: string) => {
      const path = (await takePendingOpen()) ?? fallback
      if (!path) return false
      if (path === last.path && Date.now() - last.at < 5000) return true
      last = { path, at: Date.now() }
      if (replace) router.history.replace(path)
      else router.history.push(path)
      return true
    }
    let timers: ReturnType<typeof setTimeout>[] = []
    const stopLooking = () => {
      timers.forEach(clearTimeout)
      timers = []
    }
    const look = (replace: boolean) => {
      stopLooking()
      void open(replace).then((found) => {
        if (found) return
        // Later finds add a page (the person may have moved on from where the app opened).
        timers = PENDING_RETRY_MS.map((ms) => setTimeout(() => void open(false).then((f) => f && stopLooking()), ms))
      })
    }
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'open' || typeof e.data.url !== 'string') return
      const url = new URL(e.data.url, location.origin)
      if (url.origin !== location.origin) return
      stopLooking()
      void open(false, url.pathname + url.search + url.hash)
    }
    const onVisible = () => document.visibilityState === 'visible' && look(false)
    look(true) // just started: opened by a tap, maybe at / instead of its link
    navigator.serviceWorker.addEventListener('message', onMessage)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      stopLooking()
      navigator.serviceWorker.removeEventListener('message', onMessage)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [router])
  // The app icon's number follows the unread count while the app is open.
  useEffect(() => setBadge(totalUnread), [totalUnread])

  // Timings from this device, for finding what feels slow (lib/perf.ts).
  useEffect(() => startPerfLog(router), [router])
  // The note editor, ready before the first note or channel that needs it is opened (lib/note-editor.ts).
  useEffect(() => whenQuiet(loadNoteEditor), [])

  // Offline: whether Nocha answers, and changes made without it
  // (lib/outbox.ts) sent when it's back: now, when the connection returns, when the app comes back
  // into view. Sending one brings the page up to date before it leaves the queue.
  useEffect(() => {
    startOfflineWatch()
    // sync: it resolves only once the new data is in. Without it the loaders run in the background, and
    // the queued change goes first: the page shows the old state again for a moment.
    setOutboxRefresh(() => router.invalidate({ filter: notAgents, sync: true }))
    const openDrafts = { label: 'Open Drafts', onClick: () => void router.navigate({ to: '/drafts' }) }
    const send = () => {
      if (document.visibilityState !== 'visible') return
      void flushOutbox()
      sendNoteDrafts(({ saved, stuck }) => {
        if (saved.length) toast(`Saved what you wrote in ${saved.length === 1 ? `“${saved[0].split('/').pop()}”` : `${saved.length} notes`}`, { icon: '📝' })
        if (stuck) toast('Something you wrote couldn’t be saved by itself', { icon: '📝', action: openDrafts })
      })
    }
    const offReachable = onReachable(send)
    // Back online: live data in place of the kept copy.
    const online = () => {
      send()
      void router.invalidate({ filter: notAgents })
    }
    // Anything else done offline that had no say of its own (making a note, renaming one…): a note
    // that it didn't go through because Nocha can't be reached, not a silent failure.
    const unhandled = (e: PromiseRejectionEvent) => {
      if (!isUnavailable(e.reason)) return
      e.preventDefault()
      failed(e.reason)
    }
    send()
    // And by the clock: after a short outage nothing may say that Nocha answers again.
    const again = setInterval(() => document.visibilityState === 'visible' && void flushOutbox(), 30_000)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', send)
    window.addEventListener('unhandledrejection', unhandled)
    return () => {
      offReachable()
      clearInterval(again)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', send)
      window.removeEventListener('unhandledrejection', unhandled)
    }
  }, [router])

  // Live updates: the server says when a channel changes. Also refresh when the page comes
  // back into view, since phones pause background connections.
  useEffect(() => {
    const reloads = trackReloads(router)
    const live = liveRefresh({
      reloadedAt: reloads.reloadedAt,
      all: () => void measureLive(() => router.invalidate({ filter: notAgents })),
      sidebar: () => void router.invalidate({ filter: (m) => m.routeId === '__root__' }),
      hidden: () => document.visibilityState === 'hidden',
    })
    // A deploy since this page loaded: its server functions and scripts are gone, so saves would fail.
    // Reload when the app comes back into view (unsaved note text is kept as a draft and restored), or
    // at the next page change if no note has unsaved text. Once the new build's files are here: until then this
    // page goes on, so that reload is short.
    let stale = false
    let newBuild = ''
    const events = liveEvents('/api/events', {
      space: (id) => {
        if (id !== SPACE) location.replace('/')
      },
      message: live.changed,
      build: (server) => {
        if (server === BUILD || server === 'dev' || BUILD === 'dev') {
          stale = false
          newBuild = ''
        } else if (server !== newBuild) {
          newBuild = server
          void fetchNewBuild().then(() => {
            if (newBuild === server) stale = true
          })
        }
      },
      back: live.changed,
    })
    // Nocha answers again, after pages were given kept copies (public/sw.js): what's on screen may be one. Not
    // over and over on a connection where every answer is late.
    let caughtUp = 0
    const offReachable = onReachable(() => {
      events.retry()
      if (Date.now() - caughtUp < 60_000) return
      caughtUp = Date.now()
      live.changed()
    })
    let reloading: ReturnType<typeof setTimeout> | undefined
    const offNav = router.subscribe('onBeforeNavigate', (e) => {
      if (!stale || !e.pathChanged || hasUnsavedDraft()) return
      clearTimeout(reloading) // it would call this off, and stay at the old page
      location.assign(e.toLocation.href)
    })
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      events.retry()
      clearTimeout(reloading)
      if (stale) reloading = setTimeout(() => location.reload(), RELOAD_WAIT_MS)
      else live.refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      events.stop()
      clearTimeout(reloading)
      offReachable()
      offNav()
      live.stop()
      reloads.stop()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [router])

  return (
    // Phone: the channel list is home, and a channel replaces it. Wide: the rail, the side panel
    // and the pane side by side, the pane scrolling on its own (a card floating in the side
    // panel's colour). Phone: the rail is a tab bar along the bottom.
    <PaletteContext value={settings.palette}>
    <HuesContext value={hues}>
    <ConnectionProvider>
      <div ref={shellRef} className={ui.shell}>
        <Rail pathname={pathname} counts={counts} order={tabOrder} />
        <aside
          ref={homeRef}
          data-home-panel
          data-scroll-restoration-id="home"
          className={cn(
            'sidebar-scope h-full overflow-y-auto md:sticky md:top-0 md:block md:h-dvh',
            !atHome && 'hidden',
          )}
        >
          <ChannelList projects={data.projects} section={sectionOf(pathname)} channels={channels} stars={stars} sections={sections} sectionOrder={sectionOrder} notesTree={notesTree} threads={threads} reminders={reminders} drafts={drafts} newNotes={newNotes} anyNotesNews={anyNotesNews} setup={setup} update={update} />
        </aside>
        <section
          ref={pageRef}
          className={cn(
            ui.paneFrame,
            // Over Home, which stays under it as it is.
            atHome && (shell ? 'max-md:absolute max-md:inset-0 max-md:z-20' : 'hidden'),
            // To-do and Read later are tabs on a phone: room for the tab bar under them.
            isTabPage(pathname) && ui.paneFrameTabs,
          )}
        >
          {/* The outer box rounds and clips (scrollbar included); the inner one scrolls, and is the size
              container a page can fit itself to on a computer (100cqh: the calendar's hours). */}
          <div
            style={side ? ({ '--page-head': pageHead ?? 'var(--pane-header)' } as React.CSSProperties) : undefined}
            className={cn(
              ui.paneCard,
              // A note beside the page (a [[link]] opened on a computer): the thread pane's size,
              // its header level with the page's (components/PaneTop.tsx).
              (side || shell) && 'relative',
              side && 'lg:grid lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)]',
            )}
          >
            {/* Keyed: another page is another pane, so no scroll carries over (lib/page-top.ts). */}
            <div key={paneKey} id="pane" data-scroll-restoration-id="pane" ref={paneRef} inert={!!shell} className={cn('h-full overflow-y-auto md:[container-type:size] pane-scroll', landed && 'after-shell', side && pageHead && 'split-scroll lg:[--split-head:var(--page-head)]')}>
              <Outlet />
            </div>
            {shell && <PageShell key={shell.pathname} at={shell.pathname} beside={!!side && shell.side} channels={channels} notesTree={notesTree} />}
            {side && (
              <>
                {pageHead && <PaneTopLine top={pageHead} />}
                {sideThread(side.slug) !== null ? (
                  <ThreadSidePane key={side.slug} isNew={sideThread(side.slug) === NEW_THREAD} thread={side.thread ?? null} away={side.away} reveal={sideRef} />
                ) : sideTag(side.slug) !== null ? (
                  <TagSide key={side.slug} view={side.tag ?? null} away={side.away} />
                ) : sideTodo(side.slug) ? (
                  <TodoSide key={side.slug} item={side.todo ?? null} away={side.away} />
                ) : (
                  <NoteSidePane key={side.slug} note={side.note} away={side.away} slug={side.slug} reveal={sideRef} />
                )}
              </>
            )}
          </div>
        </section>
        <TabBar pathname={pathname} counts={counts} order={tabOrder} />
        <NavProgress off={!!shell} />
        {/* Select text in a post or note: a Quote button by it. */}
        <QuoteSelection />
        <KeptChanges />
        {/* ⌘/Ctrl+K and the other keys (components/QuickSwitcher.tsx). */}
        <QuickSwitcher channels={channels} stars={stars} sections={sections} sectionOrder={sectionOrder} notes={notesTree.notes} folders={notesTree.folders} folderChannels={notesTree.channels} opened={recent?.opened} runner={runner} voice={data.voice ?? true} onUsed={usedKey} />
        <FolderPickerHost />
        <SectionDialogs />
        <AskHost />
        <Tooltips />
        <Toaster
          theme={settings.mode}
          // Top-right, clear of the composers and bars at the bottom; full width at the top on a phone.
          position="top-right"
          duration={4000}
          visibleToasts={1}
          offset={{ top: 16, right: 16 }}
          mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 8px)', left: 8, right: 8 }}
        />
      </div>
    </ConnectionProvider>
    </HuesContext>
    </PaletteContext>
  )
}
