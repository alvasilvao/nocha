// What I change on a message: its to-do, Read later links, reactions and reminder, and saving it as a note.
// Each shows at once, is taken back if Nocha refuses it, and most can be undone from their toast.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { whenLabel } from '#/components/MessageMenu'
import { setReaction, setReminder } from '#/functions/messages'
import type { Message } from '#/functions/messages'
import { saveMessageNote } from '#/functions/notes'
import { setMessageTodo } from '#/functions/todos'
import { useOpenNote } from '#/hooks/use-open-note'
import { noteSlug } from '#/lib/note-links'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'

export function useMessageChanges(m: Message) {
  const router = useRouter()
  // Shown at once; the server's answer (and the refresh after it) catches up.
  const [todo, setTodo] = useState(m.todo)
  const [savedUrls, setSavedUrls] = useState(() => new Set(m.savedUrls))
  useEffect(() => setTodo(m.todo), [m.todo])
  useEffect(() => setSavedUrls(new Set(m.savedUrls)), [m.savedUrls])

  const openNote = useOpenNote()
  const saveNote = async () => {
    const r = await saveMessageNote({ data: m.id }).catch((e: unknown) => ({ ok: false as const, error: e }))
    if (!r.ok) return failed(r.error, "Couldn't save it")
    router.invalidate()
    toast(`Saved in ${r.id}`, { icon: '📝', action: { label: 'Open', onClick: () => openNote(noteSlug(r.id)) } })
  }

  // item: the pressed item's title, or null for the whole message. on: undefined toggles it.
  const changeTodo = async (item: string | null, on?: boolean, undoable = true) => {
    let now: boolean
    // The whole message: its mark flips at once. (An item's can't be told before the server answers.)
    const before = todo
    if (item === null) setTodo(on ?? !todo)
    try {
      ;({ on: now } = await setMessageTodo({ data: { messageId: m.id, item, on } }))
    } catch (e) {
      setTodo(before)
      failed(e, "Couldn't update To-do")
      return
    }
    if (now) setTodo(true)
    router.invalidate()
    if (undoable)
      toast(now ? `Added to today's to-dos${item ? `: ${item}` : ''}` : 'Removed from To-do', {
        icon: '✅',
        action: { label: 'Undo', onClick: () => changeTodo(item, !now, false) },
      })
  }

  const changeReadLater = async (url: string, on: boolean, undoable = true) => {
    const mark = (saved: boolean) =>
      setSavedUrls((s) => {
        const n = new Set(s)
        if (saved) n.add(url)
        else n.delete(url)
        return n
      })
    mark(on)
    // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
    let r: 'sent' | 'queued'
    try {
      r = await enqueue({ kind: 'later-save', messageId: m.id, url, on })
    } catch (e) {
      mark(!on)
      failed(e, "Couldn't update Read later")
      return
    }
    if (r === 'queued') return savedOffline(on ? 'Saved to Read later on this device' : 'Taken off Read later on this device')
    if (undoable)
      toast(on ? 'Saved to Read later' : 'Removed from Read later', {
        icon: '📖',
        action: { label: 'Undo', onClick: () => changeReadLater(url, !on, false) },
      })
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
    setReminderState(dueAt === null ? null : { dueAt, due: false })
    try {
      await setReminder({ data: { messageId: m.id, dueAt } })
    } catch (e) {
      setReminderState(before)
      failed(e)
      return
    }
    router.invalidate()
    if (dueAt === null) toast('Reminder cancelled', { icon: '⏰' })
    else
      toast(`I'll remind you ${whenLabel(dueAt).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`, {
        icon: '⏰',
        action: before ? undefined : { label: 'Undo', onClick: () => remind(null) },
      })
  }

  return { todo, changeTodo, savedUrls, changeReadLater, reactions, react, reminder, remind, saveNote }
}

export type MessageChanges = ReturnType<typeof useMessageChanges>
