import type { Parts } from '#/styles/parts'

/**
 * Default: a strong, dark side panel in every mode, a dense list of posts with bold names and 36px
 * avatars, a toolbar on hover, day pills on a line. Its values are in default.css.
 */
export const defaultStyle: Parts = {
  // Phone: exactly the screen, and nothing in it scrolls but the panes. With the page scrolling under
  // them, iOS could leave the headers, ask box and tab bar floating mid-screen after the keyboard.
  shell: 'max-md:relative max-md:top-[var(--chat-top,0px)] max-md:h-[var(--chat-height,100dvh)] max-md:overflow-clip md:min-h-dvh md:grid md:grid-cols-[4.5rem_280px_1fr] md:bg-sidebar',
  paneFrame: 'min-w-0 max-md:h-full md:block md:h-dvh md:py-3 md:pr-3',
  paneFrameTabs: 'pb-[calc(env(safe-area-inset-bottom)+var(--tab-bar))] md:pb-3',
  paneCard: 'h-full bg-background md:overflow-hidden md:rounded-lg md:shadow-lg md:shadow-black/20',
  postColumn: 'mx-auto w-full max-w-[50rem]',
  // The posts' column less their own padding (message: md:px-5).
  composerColumn: 'mx-auto w-full max-w-[47.5rem]',
  groupPosts: true,
  message: 'gap-2 px-4 transition-colors hover:bg-muted/50 md:px-5',
  messageFull: 'pt-2 pb-1',
  messageCompact: 'py-0.5',
  messageGutter: 'w-9 shrink-0',
  messageAvatar: 'pt-0.5',
  messageHoverTime: 'invisible block text-right text-[11px] leading-[22px] text-muted-foreground tabular-nums group-hover:visible',
  messageByline: 'flex items-baseline gap-2 leading-[22px]',
  messageAuthor: 'text-(length:--body-size) font-name',
  messageTime: 'text-xs text-muted-foreground tabular-nums',
  reaction: 'flex h-7 items-center rounded-full border border-primary/40 bg-primary/10 px-2 text-[15px] leading-none',
  reactionAdd: 'grid h-7 w-8 place-items-center rounded-full border text-muted-foreground hover:text-foreground',
  agentMark: 'inline-flex h-7 items-center rounded-full border bg-muted px-2 text-[15px] leading-none',
  messageToolbar:
    'absolute -top-4 right-5 z-10 hidden [article:first-of-type>&]:top-1 items-center rounded-lg border bg-background p-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 md:flex',
  messageTool: 'size-8 rounded-md text-muted-foreground hover:text-foreground',

  unreadDot: 'shrink-0 rounded-full bg-unread',
  unreadTitle: 'font-bold text-foreground',
  unreadText: 'text-foreground',
  readText: 'text-foreground/90',

  tileMd: 'size-9 rounded-lg text-xl',
  tileSm: 'size-6 rounded-md text-sm',

  paneHeader:
    'sticky top-0 z-20 flex h-(--pane-header) items-center gap-2 border-b bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md md:px-5',
  paneTitle: 'flex min-w-0 items-center gap-1 truncate text-lg font-title',
  dayLine: 'absolute inset-x-0 top-[1.05rem] h-px bg-border',
  dayPillBox: 'relative pt-1 flex justify-center',
  dayPill: 'rounded-full border bg-background px-3 py-0.5 text-[13px] font-bold shadow-xs',
  newLine: 'h-px flex-1 bg-destructive',
  newLabel: 'rounded-sm bg-background pl-1.5 text-xs font-bold text-destructive',

  rail: 'sticky top-0 hidden h-dvh flex-col items-center gap-1 overflow-y-auto py-3 [scrollbar-width:none] md:flex',
  railBackground: 'color-mix(in oklch, var(--panel), black 28%)',
  railItem:
    'group flex w-14 flex-col items-center gap-0.5 py-1 text-[11px] font-bold text-muted-foreground transition-colors select-none [-webkit-touch-callout:none] hover:text-foreground data-[menu]:text-foreground aria-[current=page]:text-foreground',
  railItemIcon:
    'relative grid size-9 place-items-center rounded-lg transition-colors group-hover:bg-accent group-data-[menu]:bg-accent group-aria-[current=page]:bg-sidebar-accent group-aria-[current=page]:text-sidebar-accent-foreground [&_svg]:size-5',
  railIcon:
    'grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors select-none [-webkit-touch-callout:none] hover:bg-accent hover:text-foreground data-[menu]:bg-accent data-[menu]:text-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground [&_svg]:size-[18px]',
  railAdd: "mt-1 size-10 rounded-lg border bg-background [&_svg:not([class*='size-'])]:size-5",
  tabBar: 'absolute inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t pb-[env(safe-area-inset-bottom)] md:hidden',
  tabItem:
    'group flex h-(--tab-bar) flex-col items-center justify-center gap-1 text-[11px] font-bold text-muted-foreground select-none [-webkit-touch-callout:none] data-[menu]:text-foreground data-[pressed]:text-foreground aria-[current=page]:text-foreground',
  tabItemIcon:
    'relative grid h-8 w-12 max-w-full place-items-center rounded-lg transition-colors group-data-[menu]:bg-accent group-data-[pressed]:bg-accent group-aria-[current=page]:bg-sidebar-accent group-aria-[current=page]:text-sidebar-accent-foreground [&_svg]:size-5',
  count: 'absolute grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[11px] font-bold tabular-nums',
  countUnread: 'bg-unread text-unread-foreground',
  countQuiet: 'bg-muted-foreground/25 text-foreground',

  bandHeader: 'mb-1 flex h-14 items-center justify-between px-4 md:mb-0',
  bandTitle: 'text-lg font-title tracking-tight',
  shortcuts: 'flex gap-2 overflow-x-auto px-4 pt-1 [scrollbar-width:none] md:block md:overflow-visible md:px-0',
  shortcut: [
    'group/short flex text-muted-foreground transition-colors data-[lit]:font-bold data-[lit]:text-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground',
    'max-md:min-w-[6.5rem] max-md:flex-[1_0_auto] max-md:flex-col max-md:items-start max-md:rounded-xl max-md:bg-[color-mix(in_oklch,var(--sidebar),white_8%)] max-md:px-2.5 max-md:py-2.5 max-md:[div:not(:has(>:nth-child(3)))>&]:grid max-md:[div:not(:has(>:nth-child(3)))>&]:grid-cols-[auto_minmax(0,1fr)] max-md:[div:not(:has(>:nth-child(3)))>&]:content-center max-md:[div:not(:has(>:nth-child(3)))>&]:items-center max-md:[div:not(:has(>:nth-child(3)))>&]:gap-x-3 max-md:[div:not(:has(>:nth-child(3)))>&]:[&>svg]:row-span-2 max-md:[div:not(:has(>:nth-child(3)))>&]:[&>span]:mt-0 max-md:text-[15px] max-md:leading-snug max-md:active:bg-[color-mix(in_oklch,var(--sidebar),white_14%)]',
    'md:mx-2 md:items-center md:gap-2.5 md:rounded-md md:px-3 md:hover:bg-accent',
  ].join(' '),
  shortcutCount: 'text-[13px] font-normal tabular-nums group-data-[lit]/short:font-semibold group-data-[lit]/short:text-unread group-data-[status=active]/short:text-inherit',
  panelLink:
    'mx-2 flex items-center gap-2.5 rounded-md px-3 max-md:px-2 pl-[calc(0.75rem+var(--row-indent,0px))] max-md:pl-[calc(0.5rem+var(--row-indent,0px))] text-muted-foreground transition-colors hover:bg-accent data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground',
  panelLinkOn: 'bg-sidebar-accent text-sidebar-accent-foreground',
  channelRow: [
    'group/row relative flex touch-pan-y items-center gap-2.5 rounded-md bg-sidebar px-3 max-md:px-2 pl-[calc(0.75rem+var(--row-indent,0px))] max-md:pl-[calc(0.5rem+var(--row-indent,0px))] select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]',
    // Hover mixes white into the panel colour; so does the row whose menu is open.
    'hover:bg-[color-mix(in_oklch,var(--sidebar),white_9%)] data-[menu]:bg-[color-mix(in_oklch,var(--sidebar),white_9%)]',
    'data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground',
    'transition-[background-color] duration-200',
    // Pressed, and held (data-pressed, from useLongPress): lit at once (no fade), so the tap shows before the page does.
    'active:bg-[color-mix(in_oklch,var(--sidebar),white_14%)] active:duration-0 data-[pressed]:bg-[color-mix(in_oklch,var(--sidebar),white_14%)] data-[pressed]:duration-0',
  ].join(' '),
  channelRead: 'text-muted-foreground max-md:text-foreground/80',
  rowCount: 'shrink-0 text-[13px] font-semibold tabular-nums text-muted-foreground group-data-[status=active]/row:text-inherit',
  headCount: 'h-5 min-w-5 shrink-0 justify-center rounded-full px-1.5 text-xs font-bold tabular-nums',
}
