/**
 * A style's recipe: the Tailwind classes of the parts that make a design what it is (messages,
 * headers, the rail, the side panel's rows). Components take their look from here, through
 * useParts(), and keep only layout and behaviour in their own className. Values (font, radius,
 * text sizes, row heights, the panel's colours) are CSS variables, in src/styles/<style>.css.
 *
 * Every style gives every part, so TypeScript says what a new style still has to decide.
 * Classes are written out in full (no string building): Tailwind finds them by reading this folder.
 */
export type Parts = {
  // ── The frame (routes/__root.tsx) ──────────────────────────────────────────────────────
  /** The whole app: on a computer, the grid of rail, side panel and pane. */
  shell: string
  /** Around the pane; the extra on a phone's tab pages (room for the tab bar). */
  paneFrame: string
  paneFrameTabs: string
  /** The pane itself, holding the page. */
  paneCard: string

  /** A channel's posts: a centred column, its text about as wide as a note's, however wide the pane. */
  postColumn: string
  /** The box under them (components/Composer.tsx): in line with the posts, inside its full-width bar. */
  composerColumn: string

  // ── Messages (components/MessageItem.tsx) ──────────────────────────────────────────────
  /** Whether a post by the same author shortly after the last one joins it, without avatar and name. */
  groupPosts: boolean
  /** The message's row, at rest; the page adds its states (to-do, reminder, pressed, menu open). */
  message: string
  /** Extra for a message that starts a group (avatar and name) and for one that continues it. */
  messageFull: string
  messageCompact: string
  /** The column the avatar sits in; the time on hover in a continued post. */
  messageGutter: string
  messageAvatar: string
  messageHoverTime: string
  /** Author, time and badges on one line; the author's name; the time. */
  messageByline: string
  messageAuthor: string
  messageTime: string
  /** The reactions under the text: one I gave, and the + to add one. */
  reaction: string
  reactionAdd: string
  /** The agent's mark on a message of mine (👀, ✅…), before my reactions. */
  agentMark: string
  /** The toolbar over a message's corner on hover (wide screens), and each of its buttons. */
  messageToolbar: string
  messageTool: string

  // ── Unread, the same on every page (InboxRow, ChannelList, QuickSwitcher, ThreadFooter) ──
  /** The dot, in the palette's unread colour; its size and place are the component's. */
  unreadDot: string
  /** The name or title of what's unread, and a line of its text under it. */
  unreadTitle: string
  unreadText: string
  /** Both, once read, in the lists of what's waiting: grey, but darker than small print (text-muted-foreground), which was too faint there. */
  readText: string

  // ── Avatars and channel tiles (components/IconTile.tsx) ───────────────────────────────
  tileMd: string
  tileSm: string

  // ── The pane's header and dividers (components/PaneHeader.tsx) ────────────────────────
  paneHeader: string
  paneTitle: string
  /** The day's line across the pane, and its pill. */
  dayLine: string
  dayPillBox: string
  dayPill: string
  /** Where unread messages start: its line and its "New". */
  newLine: string
  newLabel: string

  // ── Places (components/NavRail.tsx) ───────────────────────────────────────────────────
  /** The rail down the left (computer): its classes, and its background (inline, over .sidebar-band). */
  rail: string
  railBackground: string
  railItem: string
  railItemIcon: string
  railIcon: string
  railAdd: string
  /** The tab bar along the bottom (phone; its background is railBackground), its items and their icons. */
  tabBar: string
  tabItem: string
  tabItemIcon: string
  /** A count in a place's corner; unread (the palette's unread colour) or a quiet one. */
  count: string
  countUnread: string
  countQuiet: string

  // ── The side panel (components/ChannelList.tsx, sidebar-styles.ts) ─────────────────────
  /** Its top band: the "Nocha" title row. */
  bandHeader: string
  bandTitle: string
  /** What's waiting (Threads & DMs, Catch up, New in notes, Reminders, Drafts): their box, each one (a card on a
   *  phone, a row on a computer; data-lit: something new in it), and its count. */
  shortcuts: string
  shortcut: string
  shortcutCount: string
  /** A plain row (Settings' sections, an update) and the open one. */
  panelLink: string
  panelLinkOn: string
  /** A channel's row: at rest, then its states (hover, open, pressed). */
  channelRow: string
  /** The name of a read channel (an unread one: unreadTitle). */
  channelRead: string
  /** How many unread posts, on a channel's row: plain text, the bold name does the calling. */
  rowCount: string
  /** The count beside a heading (Finish setting up). */
  headCount: string
}
