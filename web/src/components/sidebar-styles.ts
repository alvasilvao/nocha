/** A section heading in the side panel ("Starred", "Channels", "Notes"): it folds its rows away.
 *  As big as the rows, in black weight, its arrow as wide as the rows' icons, so its name starts about where theirs do.
 *  On a phone, arrows and icons start 16px in, in line with the header and the cards. */
export const sectionTrigger =
  'group mx-2 mt-4 mb-0.5 flex h-8 items-center gap-1.5 rounded-md px-3 text-(length:--sidebar-size) font-name text-foreground transition-colors hover:bg-accent max-md:mt-5 max-md:gap-2.5 max-md:px-2'

/**
 * Rows of the side panel use this height and text size by default
 * (the style's --sidebar-row and --sidebar-size: 40px and 17px on a phone, 28px and 15px on
 * a computer). Inside phone sections the rows are 34px tall, with the same text and icons.
 */
export const sidebarRow = 'h-(--sidebar-row) text-(length:--sidebar-size)'
/** A section's rows: what's in them starts under its name, not its arrow; lit, a row is as wide as any. The rows read --row-indent. */
export const sectionRows = '[--row-indent:24px] max-md:[--sidebar-row:2.125rem]'
export const sidebarIcon = 'size-[18px] shrink-0 max-md:size-[22px]'
export const sectionArrow = 'size-[18px] shrink-0 p-0.5 max-md:size-[22px] max-md:p-[3px] transition-transform group-data-[state=open]:rotate-90'
/** A row with a menu (RowMenu.tsx): held or with it open, it's lit, and a finger on it selects no text. */
export const rowMenuLook = 'select-none [-webkit-touch-callout:none] data-[menu]:bg-accent data-[pressed]:bg-accent'
