// A day's note, or another post of mine that's a note, read at the head of its thread: drawn by the editor it's written in in the Journal (NoteText.tsx), so the
// two are always the same, but only to read: it's written in the Journal, which may be beside it.
import { getRouteApi } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import type { NoteEditorHandle } from '#/components/NoteEditor'
import { NoteText } from '#/components/NoteText'
import { useOpenLink } from '#/hooks/use-open-note'
import { usePlaces } from '#/hooks/use-places'
import { quoteAttr } from '#/lib/quote'

const root = getRouteApi('__root__')
const nothing = () => {}

/** `selecting`, `from`: MessageItem's. */
export function DayText({ noteId, body, html, drawn, selecting, from }: { noteId: string; body: string; html?: string; drawn?: Record<string, string>; selecting: boolean; from: Parameters<typeof quoteAttr>[0] }) {
  const notes = root.useLoaderData({ select: (d) => d.notesTree.notes })
  const version = root.useLoaderData({ select: (d) => d.notesTree.version })
  const places = usePlaces()
  const openLink = useOpenLink(notes)
  const editor = useRef<NoteEditorHandle>(null)
  // Written in meanwhile, beside it or on another device.
  useEffect(() => editor.current?.setText(body), [body])
  return (
    <div className="day-text mt-1" data-selecting={selecting ? '' : undefined} {...quoteAttr(from)}>
      <NoteText ref={editor} body={body} html={html} initial={() => body} notes={notes} drawn={drawn} places={places} version={version} onChange={nothing} onOpenLink={openLink} title={noteId.slice(noteId.lastIndexOf('/') + 1)} shortQuotes readOnly />
    </div>
  )
}
