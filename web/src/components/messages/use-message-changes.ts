// What I change on a message: its to-do, reactions and reminder, and saving it as a note.
// Each shows at once, is taken back if Nocha refuses it, and most can be undone from their toast.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { changeReminder } from '#/components/reminder-changes'
import { putOnTodo } from '#/components/todo-changes'
import { setReaction, setReminder } from '#/functions/messages'
import type { Message } from '#/functions/messages'
import { saveMessageNote } from '#/functions/notes'
import { useOpenNote } from '#/hooks/use-open-note'
import { noteSlug } from '#/lib/note-links'
import { failed } from '#/lib/notice'

export function useMessageChanges(m: Message) {
  const router = useRouter()
  // Shown at once; the server's answer (and the refresh after it) catches up.
  const [todo, setTodo] = useState(m.todo)
  useEffect(() => setTodo(m.todo), [m.todo])

  const openNote = useOpenNote()
  const saveNote = async () => {
    const r = await saveMessageNote({ data: m.id }).catch((e: unknown) => ({ ok: false as const, error: e }))
    if (!r.ok) return failed(r.error, "Couldn't save it")
    router.invalidate()
    toast(`Saved in ${r.id}`, { icon: '📝', action: { label: 'Open', onClick: () => openNote(noteSlug(r.id)) } })
  }

  // item: the pressed item's title, or null for the whole message. on: undefined toggles it.
  const changeTodo = async (item: string | null, on?: boolean) => {
    // The whole message: its mark flips at once. (An item's can't be told before the server answers.)
    const before = todo
    if (item === null) setTodo(on ?? !todo)
    // Taking one item off says nothing of the message's others: the refresh does.
    const now = await putOnTodo(router, m.id, { item, on, onChange: (is) => (is || item === null) && setTodo(is) })
    if (now === null) setTodo(before)
  }

  // Reactions and the reminder show at once; the server's answer (and the refresh) catches up.
  const [reactions, setReactions] = useState(m.reactions)
  useEffect(() => setReactions(m.reactions), [m.reactions])
  const react = async (emoji: string) => {
    const on = !reactions.includes(emoji)
    setReactions((r) => (on ? [...r, emoji] : r.filter((e) => e !== emoji)))
    try {
      await setReaction({ data: { messageId: m.id, emoji, on } })
    } catch (e) {
      setReactions((r) => (on ? r.filter((x) => x !== emoji) : [...r, emoji]))
      failed(e, "Couldn't react")
      return
    }
    router.invalidate()
  }
  const [reminder, setReminderState] = useState(m.reminder)
  useEffect(() => setReminderState(m.reminder), [m.reminder])
  const remind = async (dueAt: number | null) => {
    const before = reminder
    const set = (at: number | null) => {
      setReminderState(at === null ? null : { dueAt: at, due: false })
      return setReminder({ data: { messageId: m.id, dueAt: at } })
    }
    if (!(await changeReminder(set, dueAt, () => router.invalidate()))) setReminderState(before)
  }

  return { todo, changeTodo, reactions, react, reminder, remind, saveNote }
}

export type MessageChanges = ReturnType<typeof useMessageChanges>
