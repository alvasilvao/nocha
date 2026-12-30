// Pressing a link in the note editor opens it (NoteEditor's click handler), without the cursor going to its line first:
// that showed the line's marks ([[People/Ana|Ana]]) and moved the link from under the pointer before the click.
// So does pressing a quote that says where it's from: its lines, its fold (quote-folds.ts), or a ![[Note#^id]]'s card.
// Dragging from any of them still selects text. To edit a quote, the cursor goes in by its last line or the arrow keys;
// once it's in, a click is the editor's.
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

const LINK = '.cm-wikilink, .cm-mdlink, .cm-tag, .cm-place, .cm-footnote-ref, .cm-footnote-words'
/** Things in a quote with a press of their own. */
const CONTROL = 'a, button, input, summary, .cm-task, .cm-todo-chip, .cm-todo-edit, .cm-quote-more'

/** Where the quote pressed is from (lib/quote.ts quoteSource), if it says so. */
export const quotePressed = (target: Element) => (target.closest(CONTROL) ? null : (target.closest<HTMLElement>('[data-quote-from]')?.dataset.quoteFrom ?? null))
/** The card's own click opens it (hooks/use-open-note.ts). */
const cardPressed = (target: Element) => !target.closest(CONTROL) && !!target.closest('.cm-embed .embed:not(.embed-missing)')

/** Further than this from where it was pressed, it's a drag. */
const DRAG_PX = 4

/** `opens`: whether there's something to open where a quote is from. */
export function linkPress(opens: (source: string) => boolean): Extension {
  const pressed = (el: Element) => {
    const source = quotePressed(el)
    return !!el.closest(LINK) || cardPressed(el) || (source !== null && opens(source))
  }
  let dragged = false
  return EditorView.domEventHandlers({
    mousedown: (e, view) => {
      dragged = false
      if (e.button !== 0 || e.shiftKey || !pressed(e.target as Element)) return false
      // From the start, before the marks show and the text moves.
      const anchor = view.posAtCoords({ x: e.clientX, y: e.clientY }, false)
      const doc = view.dom.ownerDocument
      const move = (m: MouseEvent) => {
        if (!m.buttons) return stop()
        if (!dragged && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < DRAG_PX) return
        if (!dragged) view.focus()
        dragged = true
        const { length } = view.state.doc
        view.dispatch({ selection: { anchor: Math.min(anchor, length), head: view.posAtCoords({ x: m.clientX, y: m.clientY }, false) }, userEvent: 'select.pointer' })
      }
      const stop = () => {
        doc.removeEventListener('mousemove', move)
        doc.removeEventListener('mouseup', stop)
      }
      doc.addEventListener('mousemove', move)
      doc.addEventListener('mouseup', stop)
      e.preventDefault()
      return true
    },
    // The click that ends a drag opens nothing.
    click: (e) => {
      if (!dragged) return false
      dragged = false
      e.preventDefault()
      return true
    },
  })
}
