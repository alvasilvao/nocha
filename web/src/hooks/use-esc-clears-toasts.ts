import { useEffect } from 'react'
import { toast } from 'sonner'

/** Esc clears the toasts first, wherever the cursor is; only the next Esc reaches the box, menu, dialog or pane.
 * On the window, going down: before every other Esc of the page. Shift+Esc is mark everything read. */
export function useEscClearsToasts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !toast.getToasts().length) return
      e.preventDefault()
      e.stopImmediatePropagation()
      toast.dismiss()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}
