// A pane beside the page (a thread, or a note opened from a [[link]]) starts under the page's
// header, so the header reads as one bar across the whole width. The page column stays full
// height; these fill the corner above the pane. The box they go in is a grid with two rows (the
// header's height, then the rest) and `relative`; the page column spans both rows.

/** The corner above the pane: the header's background, carrying it across. */
export function PaneTopFill() {
  return <div aria-hidden className="hidden bg-background lg:col-start-2 lg:row-start-1 lg:block" />
}

/**
 * The header's bottom line, drawn across the whole box: the page's own stops at its column (before
 * its scrollbar), the corner has none. `top` is the header's height.
 */
export function PaneTopLine({ top }: { top: string }) {
  return (
    <div
      aria-hidden
      style={{ top: `calc(${top} - 1px)` }}
      className="pointer-events-none absolute inset-x-0 z-30 hidden h-px bg-border lg:block"
    />
  )
}
