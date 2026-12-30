// What's done to a to-do, wherever it's shown (To-do, the Calendar, its editor, a message's menu): each change is
// here once, with the words of its toast and its Undo. Each goes into its line in its note.
import type { AnyRouter } from '@tanstack/react-router'
import { toast } from 'sonner'
import { deleteTodo, undoDeleteTodo } from '#/functions/calendar'
import { setMessageTodo, setTodoDone } from '#/functions/todos'
import { undoCapture } from '#/functions/voice'
import { failed } from '#/lib/notice'
import type { TodoStatus } from '#/lib/todo-fields'

/** A to-do's line in its note, as the page saw it. */
export type TodoRef = { noteId: string; line: number; raw: string }

const undo = (onClick: () => unknown) => ({ label: 'Undo', onClick: () => void onClick() })

// ── The toasts ──────────────────────────────────────────────────────────────────────────

export const tickedToast = (done: boolean, onUndo: () => unknown) => toast(done ? 'Done' : 'Back on To-do', { icon: done ? '✅' : '☐', action: undo(onUndo) })

/** `said`: where it went, 'Moved to Tue 5 Jan'. */
export const movedToast = (said: string, onUndo: () => unknown) => toast(said, { icon: '📅', action: undo(onUndo) })

const STATUS_SAID: Record<TodoStatus, [string, string]> = { open: ['To do again', '☐'], doing: ['In progress', '◐'], done: ['Done', '✅'], cancelled: ['Cancelled', '⊖'] }
export const statusToast = (status: TodoStatus, onUndo: () => unknown) => toast(STATUS_SAID[status][0], { icon: STATUS_SAID[status][1], action: undo(onUndo) })

export const deletedToast = (onUndo: () => unknown) => toast('Deleted from its note', { icon: '🗑️', duration: 8000, action: undo(onUndo) })

/** One typed was added, as this line of that note. */
export const addedToast = (added: { noteId: string; raw: string }, refresh: () => unknown, text?: string) =>
  toast('Added to To-do', {
    icon: '✅',
    duration: 8000,
    description: text && text.length > 80 ? text.slice(0, 80) + '…' : text,
    action: undo(async () => {
      const u = await undoCapture({ data: { id: added.noteId, line: added.raw } }).catch(() => null)
      void refresh()
      if (!u?.ok) toast('It was changed since, so it stays')
    }),
  })

// ── The changes ─────────────────────────────────────────────────────────────────────────

/**
 * Ticks it (`done`) or unticks it. Whether it went. `show`: draws the tick while it's saved (useInstantDone), for its
 * Undo too. `onLine`: it's on another line now (a repeating one's next goes in above it).
 */
export async function tickTodo(
  router: AnyRouter,
  ref: TodoRef,
  done: boolean,
  opts: { show?: <T>(done: boolean, save: () => Promise<T>) => Promise<T | undefined>; onLine?: (line: number) => void } = {},
  undoing = false,
): Promise<boolean> {
  const save = async () => {
    const r = await setTodoDone({ data: { noteId: ref.noteId, line: ref.line, raw: ref.raw, done } }).catch((e: unknown) => ({ ok: false as const, error: e }))
    if (!r.ok) failed(r.error, 'Couldn’t change it')
    else if (r.line !== ref.line) opts.onLine?.(r.line)
    await router.invalidate()
    return r.ok ? r : null
  }
  const r = await (opts.show ? opts.show(done, save) : save())
  if (!r) return false
  if (!undoing) tickedToast(done, () => tickTodo(router, { noteId: ref.noteId, line: r.line, raw: r.raw }, !done, opts, true))
  return true
}

/** Deletes its line from its note. Whether it went. */
export async function deleteTodoLine(router: AnyRouter, ref: TodoRef, onDeleted?: () => void) {
  let at: number
  try {
    at = (await deleteTodo({ data: { noteId: ref.noteId, line: ref.line, raw: ref.raw } })).line
  } catch (e) {
    failed(e, 'Couldn’t delete it')
    return false
  }
  onDeleted?.()
  await router.invalidate()
  deletedToast(async () => {
    await undoDeleteTodo({ data: { noteId: ref.noteId, line: at, raw: ref.raw } }).catch((e: unknown) => failed(e, 'Couldn’t put it back'))
    await router.invalidate()
  })
  return true
}

/**
 * Puts a message on To-do (or `item`, one thing in it), or takes it off; `on` left out: the other way from now.
 * Whether it's on it now, or null if that didn't go through. `onChange`: told so too, also after an Undo.
 */
export async function putOnTodo(
  router: AnyRouter,
  messageId: number,
  { item = null, on, onChange }: { item?: string | null; on?: boolean; onChange?: (on: boolean) => void } = {},
  undoing = false,
): Promise<boolean | null> {
  let now: boolean
  try {
    now = (await setMessageTodo({ data: { messageId, item, on } })).on
  } catch (e) {
    failed(e, "Couldn't update To-do")
    return null
  }
  onChange?.(now)
  void router.invalidate()
  if (!undoing)
    toast(now ? 'Added to To-do' : 'Removed from To-do', {
      icon: '✅',
      description: item ?? undefined,
      action: undo(() => putOnTodo(router, messageId, { item, on: !now, onChange }, true)),
    })
  return now
}
