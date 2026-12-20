// What kind of screen the page is on, as the CSS sees it (Tailwind's breakpoints in styles.css).
// Browser only: on the server these all answer false.

const matches = (query: string) => typeof matchMedia !== 'undefined' && matchMedia(query).matches

/** Phone layout: below Tailwind's `md` (56.25rem in styles.css): tab bar, swipes, one page at a time. */
export const isNarrow = () => matches('(max-width: 56.249rem)')

/** Wide enough for the side pane beside the page: Tailwind's `lg` (1024 px), as NoteSidePane's `lg:flex`. */
export const isWide = () => matches('(min-width: 1024px)')

/** A touch screen (no hover, no precise pointer). */
export const isCoarsePointer = () => matches('(pointer: coarse)')

export const prefersReducedMotion = () => matches('(prefers-reduced-motion: reduce)')

/** Opened from the Home Screen (an installed web app), not in a browser tab. */
export const isStandalone = () =>
  matches('(display-mode: standalone)') ||
  (typeof navigator !== 'undefined' && (navigator as { standalone?: boolean }).standalone === true)
