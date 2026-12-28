// Pressing a link in the note editor opens it (NoteEditor's click handler), without the cursor going to its line first:
// that showed the line's marks ([[People/Ana|Ana]]) and moved the link from under the pointer before the click.
// Dragging from a link still selects text.
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

const LINK = '.cm-wikilink, .cm-mdlink, .cm-tag, .cm-place'
/** Further than this from where it was pressed, it's a drag. */
const DRAG_PX = 4

export function linkPress(): Extension {
  let dragged = false
  return EditorView.domEventHandlers({
    mousedown: (e, view) => {
      dragged = false
      if (e.button !== 0 || e.shiftKey || !(e.target as HTMLElement).closest(LINK)) return false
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
