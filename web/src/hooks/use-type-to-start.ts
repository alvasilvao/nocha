// A letter or digit typed on the page, outside a text box, starts in the page's own box: To-do's, a DM's,
// a thread's, All notes' and Search's.
import { useEffect } from 'react'

/** What's typed is for something else: a text box, or a dialog or menu open over the page. */
export const keysTaken = (t: EventTarget | null) =>
  (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) ||
  !!document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [role=listbox]')

/** `on`: false while another box on the page has the letters. */
export function useTypeToStart(box: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>, on = true) {
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      const el = box.current
      if (!el || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      // An accent's own key ("Dead") starts a letter too.
      if (e.key !== 'Dead' && !/^[\p{L}\p{N}]$/u.test(e.key)) return
      if (keysTaken(e.target)) return
      // Focused before the key does its work, so the browser types it there itself (accents too).
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [box, on])
}
