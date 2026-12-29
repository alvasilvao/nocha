// A line in a post, as a quote's link back names it (lib/quote.ts): found on the page and briefly highlighted, in its
// channel (components/ChannelRoute.tsx) or its thread (components/threads/use-arrival.ts).
import { findRefLine, headingSlug } from '#/lib/blocks'
import { editorViews } from '#/lib/note-editor'

/** The line a link points at in a post: ^ and a block id (marked data-block by markdown.server.ts), or a heading. */
export function lineIn(post: Element, ref: string): HTMLElement | null {
  return renderedLine(post, ref) ?? editorLine(post, ref)
}

/** In a note's editor (the Journal, or a day in its thread). */
function editorLine(post: Element, ref: string) {
  const box = post.querySelector('.cm-editor')
  const view = box && editorViews.get(box)
  const i = view ? findRefLine(view.state.doc.toString(), ref) : -1
  if (!view || i < 0) return null
  const { node } = view.domAtPos(view.state.doc.line(i + 1).from)
  return (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.cm-line') ?? null
}

function renderedLine(post: Element, ref: string): HTMLElement | null {
  if (ref.startsWith('^')) {
    const mark = post.querySelector(`[data-block="${CSS.escape(ref.slice(1))}"]`)
    return mark?.closest<HTMLElement>('li, p, h1, h2, h3, h4, h5, h6, blockquote, td') ?? null
  }
  const want = headingSlug(ref)
  return [...post.querySelectorAll<HTMLElement>('.md h1, .md h2, .md h3, .md h4, .md h5, .md h6')].find((h) => headingSlug(h.innerText) === want) ?? null
}

export function flashLine(line: HTMLElement) {
  line.classList.add('quote-flash')
  setTimeout(() => line.classList.remove('quote-flash'), 2400)
}

/** A message and a line in it, as an address has them after its #: m<id>, m<id>/<line>. */
export function messageAt(ref: string | undefined): { id: number; line?: string } | null {
  const m = /^m(\d+)(?:\/(.+))?$/.exec(ref ?? '')
  return m ? { id: Number(m[1]), line: m[2] } : null
}
