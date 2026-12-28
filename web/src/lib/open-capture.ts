// Opens the + box, or starts recording, from elsewhere on the page (the quick switcher, ⌃⌘ or Ctrl+Alt+K):
// the side panel's + (components/CaptureButton.tsx) listens.
export type CaptureWay = 'write' | 'speak'

const EVENT = 'nocha:capture'

export const openCapture = (way: CaptureWay) => void window.dispatchEvent(new CustomEvent(EVENT, { detail: way }))

export function onOpenCapture(f: (way: CaptureWay) => void): () => void {
  const on = (e: Event) => f((e as CustomEvent<CaptureWay>).detail)
  window.addEventListener(EVENT, on)
  return () => window.removeEventListener(EVENT, on)
}
