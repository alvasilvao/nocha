// The menu of a thing on the calendar, one for all of them: a right-click on it in any view (its data-open, or
// data-item in a month's cells), a long-press in a day's list (data-held). On the hours a held finger drags.
import { useRouter } from '@tanstack/react-router'
import { Copy, ExternalLink, ListTodo, Maximize2, Zap } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { ChannelIcon } from '#/components/ChannelIcon'
import { whenLabel } from '#/components/MessageMenu'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { OpenMenu, hrefActions, menuAt } from '#/components/RowMenu'
import type { MenuAt } from '#/components/RowMenu'
import { TodoSheet, useServerTodo } from '#/components/TodoEditor'
import { useRunJob } from '#/components/agents/JobRow'
import { noteMenu, remindAction, useAllNotes } from '#/components/note-actions'
import { useTodoMenu } from '#/components/todo-menu'
import type { CalItem } from '#/functions/calendar'
import { setReminder } from '#/functions/messages'
import { setMessageTodo, setTodoDone } from '#/functions/todos'
import { useLongPress } from '#/hooks/use-long-press'
import { longDay } from '#/lib/calendar'
import { copy } from '#/lib/copy'
import { hm } from '#/lib/dates'
import { noteSlug } from '#/lib/note-links'
import { failed } from '#/lib/notice'

const thingAt = (target: Element, touch: boolean) => target.closest<HTMLElement>(touch ? '[data-held]' : '[data-open], [data-item]')

export function CalendarMenu({ items, onOpen, children }: { items: CalItem[]; onOpen: (id: string) => void; children: React.ReactNode }) {
  // The one pressed stays while its menu closes.
  const [item, setItem] = useState<CalItem | null>(null)
  const [at, setAt] = useState<MenuAt>(null)
  const [editing, setEditing] = useState<CalItem | null>(null)
  const latest = useRef(items)
  latest.current = items
  const ref = useLongPress<HTMLDivElement>((_link, target, point) => {
    const el = target && thingAt(target, !point.mouse)
    const id = el?.dataset.open ?? el?.dataset.item
    const found = latest.current.find((x) => x.id === id)
    if (!found) return
    setItem(found)
    setAt(menuAt(point))
  }, thingAt)
  return (
    <>
      <div ref={ref} className="contents">
        {children}
      </div>
      {item && <ItemMenu item={item} at={at} onClose={() => setAt(null)} onOpen={onOpen} onEdit={setEditing} />}
      {editing && <EditTodo key={editing.id} item={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function EditTodo({ item, onClose }: { item: CalItem; onClose: () => void }) {
  const server = useServerTodo(item.ref!, !!item.done)
  const source = item.href && item.sub ? { label: item.sub, href: item.href } : undefined
  return <TodoSheet open onClose={onClose} fields={item.fields!} done={!!item.done} noteDay={item.noteDay} source={source} {...server} />
}

function ItemMenu({ item, at, onClose, onOpen, onEdit }: { item: CalItem; at: MenuAt; onClose: () => void; onOpen: (id: string) => void; onEdit: (item: CalItem) => void }) {
  const router = useRouter()
  const notes = useAllNotes()
  const todoMenu = useTodoMenu()
  const run = useRunJob()

  const tick = async (done: boolean, raw: string, undoable = true) => {
    const r = await setTodoDone({ data: { noteId: item.ref!.noteId, line: item.ref!.line, raw, done } }).catch((e: unknown) => ({ ok: false as const, error: e }))
    if (!r.ok) failed(r.error, 'Couldn’t change it')
    await router.invalidate()
    if (r.ok && undoable) toast(done ? 'Done' : 'Not done', { icon: done ? '✅' : '☐', action: { label: 'Undo', onClick: () => void tick(!done, r.raw, false) } })
  }
  const remind = async (messageId: number, dueAt: number | null) => {
    try {
      await setReminder({ data: { messageId, dueAt } })
    } catch (e) {
      return failed(e)
    }
    await router.invalidate()
    toast(dueAt === null ? 'Reminder cancelled' : `Reminder set for ${whenLabel(dueAt)}`, { icon: '⏰' })
  }
  const toTodo = async (messageId: number, on = true) => {
    try {
      await setMessageTodo({ data: { messageId, on } })
    } catch (e) {
      return failed(e, 'Couldn’t update To-do')
    }
    await router.invalidate()
    toast(on ? 'Added to today’s to-dos' : 'Removed from To-do', { icon: '✅', action: on ? { label: 'Undo', onClick: () => void toTodo(messageId, false) } : undefined })
  }

  const open: MenuAction = { label: 'Open', icon: <Maximize2 />, onSelect: () => onOpen(item.id) }
  const goTo = (label: string, icon: React.ReactNode): MenuAction => ({ label, icon, onSelect: () => router.history.push(item.href!) })
  const link = item.href ? hrefActions(item.href) : []

  const modelOf = (): MenuModel => {
    const time = item.time === null ? '' : `, ${hm(new Date(item.time))}`
    const base = { title: item.title, subtitle: [longDay(item.day) + time, item.sub].filter(Boolean).join(' · '), remind: null }
    if (item.kind === 'todo')
      return item.ref && item.fields
        ? todoMenu({ item: { ref: item.ref, fields: item.fields, done: !!item.done, noteDay: item.noteDay }, first: [open], onTick: () => void tick(!item.done, item.ref!.raw), onEdit: () => onEdit(item) })
        : { ...base, actions: [open, ...link] }
    // A daily note, or a note with a reminder: the note's own menu.
    if (item.kind === 'note' || item.id.startsWith('rn:')) {
      const note = notes.tree.notes.find((n) => `/notes/${noteSlug(n.id)}` === item.href)
      if (!note) return { ...base, actions: [open, ...link] }
      const m = noteMenu(note, !!notes.tree.posts[note.id], notes.actions)
      return { ...m, actions: [open, ...m.actions] }
    }
    if (item.kind === 'post' || item.kind === 'reminder') {
      const id = Number(item.id.slice(2))
      const dueAt = item.kind === 'reminder' ? item.time : null
      return {
        ...base,
        actions: [
          open,
          goTo(`Open in ${item.sub ?? 'its channel'}`, <ChannelIcon />),
          { label: 'Add to To-do', icon: <ListTodo />, onSelect: () => void toTodo(id) },
          remindAction(dueAt),
          ...link,
        ],
        remind: { dueAt, set: (t) => void remind(id, t) },
      }
    }
    if (item.kind === 'job') {
      const job = item.id.split(':')[1]
      const toChannel = !!item.href && !item.href.startsWith('/agents')
      return {
        ...base,
        actions: [
          open,
          { label: 'Run now', icon: <Zap />, onSelect: () => void run(job) },
          ...(toChannel ? [goTo('Open its channel', <ChannelIcon />)] : []),
          { label: 'Open on Agents', icon: <ExternalLink />, onSelect: () => void router.navigate({ to: '/agents', hash: `job-${job}` }) },
        ],
      }
    }
    // Another calendar's: changed there.
    return { ...base, actions: [open, { label: 'Copy text', icon: <Copy />, onSelect: () => void copy([item.title, longDay(item.day) + time, item.location].filter(Boolean).join('\n'), 'Text') }] }
  }
  return <OpenMenu model={modelOf()} at={at} onClose={onClose} />
}
