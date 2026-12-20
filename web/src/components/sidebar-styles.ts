/** A section heading in the side panel ("Starred", "Channels", "Notes"): it folds its rows away. */
export const sectionTrigger =
  'group mx-2 mt-4 mb-0.5 flex h-8 items-center gap-1 rounded-md px-2 text-(length:--sidebar-size) text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'

/**
 * Every row of the side panel (Threads, channels, folders, notes) is this tall, in this size
 * (the style's --sidebar-row and --sidebar-size: 44px and 17px on a phone, 32px and 15px on
 * a computer), with an icon this big.
 */
export const sidebarRow = 'h-(--sidebar-row) text-(length:--sidebar-size)'
export const sidebarIcon = 'size-[18px] shrink-0'
