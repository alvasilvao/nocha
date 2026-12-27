// A pane beside the page (a thread, or a note opened from a [[link]]) is a column of its own, as tall as the
// page's: its header level with the page's and as high, each column scrolling under its own header (the
// scrollbar too: .split-scroll, styles.css). The box they go in is a grid of two columns, and `relative`.

/**
 * The headers' bottom line, drawn across the whole box: each header's own stops at its column's
 * scrollbar. `top` is the headers' height.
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
