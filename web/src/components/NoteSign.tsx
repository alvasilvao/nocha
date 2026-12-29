// The mark of one note, by which it is: a daily note has the Journal's _ (JournalMark.tsx), any other a note's : (NoteMark.tsx).
// Where a note is named, in a list or as a title; what stands for notes in general (New in notes) has NoteMark itself.
import { useLoaderData } from '@tanstack/react-router'
import type { LucideProps } from 'lucide-react'
import { JournalMark } from '#/components/JournalMark'
import { NoteMark } from '#/components/NoteMark'
import { isDailyNote } from '#/lib/note-links'

/** `id`: the note's, or its address (`noteSlug`). */
export function NoteSign({ id, ...props }: { id: string } & LucideProps) {
  const folder = useLoaderData({ from: '__root__', select: (d) => d.dailyFolder ?? 'Daily' }) // ?? an offline copy from before [folders]
  const Mark = isDailyNote(id, folder) ? JournalMark : NoteMark
  return <Mark {...props} />
}
