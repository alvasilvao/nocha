// A to-do's menu (a long-press or a right-click), the same on the To-do page and the Calendar: tick it, move it
// to another day, edit it, open its note, copy it, delete it. Each change goes into its line in its note.
import { useRouter } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { CalendarDays, CalendarX, Check, Copy, FileText, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { deleteTodo, undoDeleteTodo } from '#/functions/calendar'
import { editTodo } from '#/functions/todos'
import { useOpenNote } from '#/hooks/use-open-note'
import { DAY_SHORT, MON, addDays, parseDay } from '#/lib/calendar'
import { copy } from '#/lib/copy'
import { ymd } from '#/lib/dates'
import { noteSlug, plainLinks } from '#/lib/note-links'
import { failed } from '#/lib/notice'
import type { TodoFields } from '#/lib/todo-fields'

type Line = { noteId: string; line: number; raw: string }

const shortDay = (day: string) => {
  const d = parseDay(day)
  return `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`
}

/** The days a menu offers. Next week is its Monday, left out when that's tomorrow. */
export function dayChoices(now = new Date()) {
  const toMonday = (8 - now.getDay()) % 7 || 7
  return [
    { label: 'Today', day: ymd(now) },
    { label: 'Tomorrow', day: ymd(addDays(now, 1)) },
    ...(toMonday > 1 ? [{ label: 'Next week', day: ymd(addDays(now, toMonday)) }] : []),
  ]
}

/** Deletes a to-do's line from its note, with Undo in the toast. Whether it went. */
export async function deleteTodoLine(router: AnyRouter, ref: Line, onDeleted?: () => void) {
  let at: number
  try {
    at = (await deleteTodo({ data: { noteId: ref.noteId, line: ref.line, raw: ref.raw } })).line
  } catch (e) {
    failed(e, 'Couldn’t delete it')
    return false
  }
  onDeleted?.()
  await router.invalidate()
  toast('Deleted from its note', {
    icon: '🗑️',
    duration: 8000,
    action: {
      label: 'Undo',
      onClick: async () => {
        try {
          await undoDeleteTodo({ data: { noteId: ref.noteId, line: at, raw: ref.raw } })
        } catch (e) {
          failed(e, 'Couldn’t put it back')
        }
        await router.invalidate()
      },
    },
  })
  return true
}

export function useTodoMenu() {
  const router = useRouter()
  const openNote = useOpenNote()

  /** To another day (null: none, so its daily note's, `noteDay`, if it's in one), its time kept; Undo puts back the day and time it had. */
  const move = async (ref: Line, f: TodoFields, day: string | null, noteDay?: string) => {
    const write = (raw: string, to: TodoFields) =>
      editTodo({ data: { noteId: ref.noteId, line: ref.line, raw, text: to.text, day: to.day, start: to.start, end: to.end, remind: to.remind, repeat: to.repeat } })
    let raw: string
    try {
      raw = (await write(ref.raw, day === null ? { ...f, day, start: null, end: null } : { ...f, day })).raw
    } catch (e) {
      failed(e, 'Couldn’t move it')
      await router.invalidate()
      return
    }
    await router.invalidate()
    const now = day ?? noteDay
    toast(now ? `Moved to ${shortDay(now)}` : 'No date now', {
      icon: '📅',
      action: {
        label: 'Undo',
        onClick: async () => {
          await write(raw, f).catch((e: unknown) => failed(e, 'Couldn’t move it back'))
          await router.invalidate()
        },
      },
    })
  }

  return ({ item, onTick, onEdit, first = [] }: {
    item: { ref: Line; fields: TodoFields; done: boolean; noteDay?: string }
    /** Ticks it, or unticks it. */
    onTick: () => void
    onEdit?: () => void
    /** Lines of the page's own, on top. */
    first?: MenuAction[]
  }): MenuModel => {
    const { ref, fields: f, done, noteDay } = item
    const due = f.day ?? noteDay
    const words = plainLinks(f.text)
    return {
      title: words,
      subtitle: due ? shortDay(due) : undefined,
      actions: [
        ...first,
        { label: done ? 'Mark as not done' : 'Mark as done', icon: done ? <RotateCcw /> : <Check />, onSelect: onTick },
        // One that's done stays on its day.
        ...(done
          ? []
          : [
              ...dayChoices()
                .filter((c) => c.day !== due)
                .map((c) => ({ label: c.label, hint: shortDay(c.day), icon: <CalendarDays />, group: 'Move to', onSelect: () => void move(ref, f, c.day) })),
              ...(f.day && f.day !== noteDay
                ? [{ label: noteDay ? 'Its note’s day' : 'No date', hint: noteDay && shortDay(noteDay), icon: <CalendarX />, group: 'Move to', onSelect: () => void move(ref, f, null, noteDay) }]
                : []),
            ]),
        ...(onEdit ? [{ label: 'Edit…', icon: <Pencil />, onSelect: onEdit }] : []),
        { label: 'Open its note', icon: <FileText />, onSelect: () => openNote(noteSlug(ref.noteId)) },
        { label: 'Copy text', icon: <Copy />, onSelect: () => void copy(words, 'Text') },
        { label: 'Delete', icon: <Trash2 />, destructive: true, onSelect: () => void deleteTodoLine(router, ref) },
      ],
      remind: null,
    }
  }
}
