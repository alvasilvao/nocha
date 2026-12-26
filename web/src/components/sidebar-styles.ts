/** A section heading in the side panel ("Starred", "Channels", "Notes"): it folds its rows away.
 *  A small label, its arrow as wide as the rows' icons, so its name starts about where theirs do.
 *  On a phone, arrows and icons start 16px in, in line with the header and the cards. */
export const sectionTrigger =
  'group mx-2 mt-4 mb-0.5 flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground max-md:mt-5 max-md:gap-2.5 max-md:px-2 max-md:text-[17px] max-md:font-black max-md:text-foreground'

/**
 * Every row of the side panel (Threads, channels, folders, notes) is this tall, in this size
 * (the style's --sidebar-row and --sidebar-size: 44px and 17px on a phone, 32px and 15px on
 * a computer), with an icon this big.
 */
export const sidebarRow = 'h-(--sidebar-row) text-(length:--sidebar-size)'
export const sidebarIcon = 'size-[18px] shrink-0 max-md:size-[22px]'
export const sectionArrow = 'size-[18px] shrink-0 p-0.5 max-md:size-[22px] max-md:p-[3px] transition-transform group-data-[state=open]:rotate-90'
/** A row with a menu (RowMenu.tsx): held or with it open, it's lit, and a finger on it selects no text. */
export const rowMenuLook = 'select-none [-webkit-touch-callout:none] data-[menu]:bg-accent data-[pressed]:bg-accent'
