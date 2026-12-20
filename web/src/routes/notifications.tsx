import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { AlarmClock, Bell, CheckCheck, CircleDot, ExternalLink, ListTodo, MessagesSquare } from 'lucide-react'
import { IconTile } from '#/components/IconTile'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuModel } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getNotifications } from '#/functions/push'
import { useLongPress } from '#/hooks/use-long-press'
import { dayLabel } from '#/lib/todo-fields'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, useOutbox } from '#/lib/outbox'
import { cn } from '#/lib/utils'

// What Nocha sent to the phone that has nowhere else to live (server/notifications.server.ts):
// to-do alerts, reminders, thread replies, test pushes, for 30 days. A tap goes where the
// notification went (a to-do: where it is now) and marks it read. Unread ones are bold, with a
// dot; they're also read once what they were about is read (the post, the thread to its end, the
// to-do's note, Read later). A long-press (or a
// right-click) marks one read or unread; Mark all read, all of them. Not a sideways swipe: on a
// phone that's the tab swipe and the swipe back.
export const Route = createFileRoute('/notifications')({
  loader: () => getNotifications(),
  head: () => ({ meta: [{ title: 'Notifications · Nocha' }] }),
  component: NotificationsPage,
})

type Item = Awaited<ReturnType<typeof getNotifications>>['items'][number]

const KIND_ICON = { todo: <ListTodo />, reminder: <AlarmClock />, reply: <MessagesSquare />, test: <Bell /> }

/**
 * Marks notifications read (or unread), then reloads the page and the bell. Through the outbox
 * (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
 */
function useMark() {
  return async (ids: number[] | 'all', read = true) => {
    try {
      if ((await enqueue({ kind: 'notifications-read', ids, read })) === 'queued')
        savedOffline(read ? 'Marked read on this device' : 'Marked unread on this device')
    } catch (e) {
      failed(e, "Couldn't update the notifications")
    }
  }
}

/** Each notification read or not, counting changes still waiting to be sent. */
function useReadNow(items: Item[]) {
  const queued = useOutbox()
  return items.map((i) => {
    let read = i.read
    for (const o of queued)
      if (o.kind === 'notifications-read' && !o.failed && (o.ids === 'all' || o.ids.includes(i.id))) read = o.read
    return read === i.read ? i : { ...i, read }
  })
}

function NotificationsPage() {
  const loaded = Route.useLoaderData()
  const today = loaded.today
  const items = useReadNow(loaded.items)
  const mark = useMark()
  const unread = items.filter((i) => !i.read).length

  const days: { day: string; items: Item[] }[] = []
  for (const i of items) {
    if (days.at(-1)?.day !== i.day) days.push({ day: i.day, items: [] })
    days.at(-1)!.items.push(i)
  }

  return (
    <div>
      <PaneHeader title="Notifications" icon={<IconTile icon="🔔" size="sm" />}>
        {unread > 0 && (
          <Button variant="ghost" size="sm" onClick={() => void mark('all')} className="text-muted-foreground">
            <CheckCheck /> Mark all read
          </Button>
        )}
      </PaneHeader>
      <div className="pb-[30vh]">
        {items.length === 0 && <Empty>No notifications in the last 30 days. To-do alerts and reminders show up here.</Empty>}
        {days.map((d) => (
          <section key={d.day}>
            <h2 className="sticky top-[var(--under-head,var(--pane-header))] z-10 bg-background px-4 pt-4 pb-1 text-xs font-semibold text-muted-foreground">
              {dayLabel(d.day, today)}
            </h2>
            <div className="divide-y">
              {d.items.map((i) => (
                <Row key={i.id} item={i} today={today} mark={mark} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

/** What became of the to-do since: nothing said while it's still open as it was. */
function todoNote(t: NonNullable<Item['todo']>) {
  if (t.state === 'done') return '✓ Done'
  if (t.state === 'gone') return 'No longer in your notes'
  if (t.state === 'moved') return t.when ? `Moved to ${t.when}` : 'Moved off the calendar'
  return null
}

function Row({ item, today, mark }: { item: Item; today: string; mark: (ids: number[], read?: boolean) => Promise<void> }) {
  const router = useRouter()
  const note = item.todo ? todoNote(item.todo) : null
  const settled = item.todo && item.todo.state !== 'open'
  const unread = !item.read
  // 'sheet' (finger) or the point right-clicked (mouse); null when closed.
  const [menu, setMenu] = useState<'sheet' | { x: number; y: number } | null>(null)
  const ref = useLongPress<HTMLAnchorElement>((_link, _target, at) => setMenu(at.mouse ? { x: at.x, y: at.y } : 'sheet'))

  const open = () => {
    if (unread) void mark([item.id])
    router.history.push(item.url)
  }
  const model: MenuModel = {
    title: item.title,
    subtitle: `${dayLabel(item.day, today)} · ${item.time}`,
    actions: [
      unread
        ? { label: 'Mark read', icon: <CheckCheck />, onSelect: () => void mark([item.id]) }
        : { label: 'Mark unread', icon: <CircleDot />, onSelect: () => void mark([item.id], false) },
      { label: 'Open', icon: <ExternalLink />, onSelect: open },
    ],
    remind: null,
  }

  return (
    <div className="relative">
      <a
        ref={ref}
        href={item.url}
        data-menu={menu ? '' : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
            if (unread) void mark([item.id])
            return
          }
          e.preventDefault()
          open()
        }}
        className="flex items-start gap-3 px-4 py-3 hover:bg-accent/50 data-[menu]:bg-accent/50"
      >
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4">
          {KIND_ICON[item.kind]}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={cn(
              'line-clamp-2 leading-snug',
              unread ? 'font-semibold' : 'font-normal',
              (settled || !unread) && 'text-muted-foreground',
            )}
          >
            {item.title}
          </span>
          <span className="truncate text-sm text-muted-foreground">{item.body}</span>
          {note && <span className="mt-0.5 text-xs text-muted-foreground">{note}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-xs text-muted-foreground tabular-nums">
          {unread && <span aria-label="Unread" className="size-2 rounded-full bg-primary" />}
          {item.time}
        </span>
      </a>
      <MessageSheet model={model} open={menu === 'sheet'} onClose={() => setMenu(null)} />
      {menu !== 'sheet' && <PointMenu model={model} at={menu} onClose={() => setMenu(null)} onView={() => {}} />}
    </div>
  )
}
