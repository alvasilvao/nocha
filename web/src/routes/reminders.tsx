import { createFileRoute, useRouter } from '@tanstack/react-router'
import { TodoMark } from '#/components/TodoMark'
import { DayList } from '#/components/DayList'
import { InboxMarkAll, InboxRowBody, InboxRowMark, inboxRow, markAction } from '#/components/InboxRow'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { ReminderMark } from '#/components/ReminderMark'
import { PageMenu } from '#/components/RowMenu'
import { getNotifications } from '#/functions/push'
import { openNochaLink, openTodo } from '#/hooks/use-open-note'
import { linkedNote } from '#/lib/nocha-links'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, useOutbox } from '#/lib/outbox'

// What came due (server/notifications.server.ts): to-do alerts, and reminders on posts, notes and
// links, for 30 days. A tap marks it read and, on a computer, opens it beside the list: a to-do (components/TodoSide.tsx),
// a post's thread, a note. On a phone it goes where its push went (a to-do: where it is now); Read later always does. Unread ones are bold, with a
// dot; they're also read once what they were about is read (the post, the to-do's note,
// Read later). The button on a row, or its menu, marks it read or unread without opening it; Mark all
// read, all of them. Not a sideways swipe: on a phone that's the tab swipe and the swipe back.
export const Route = createFileRoute('/reminders')({
  loader: () => getNotifications(),
  head: () => ({ meta: [{ title: 'Reminders · Nocha' }] }),
  component: RemindersPage,
})

type Item = Awaited<ReturnType<typeof getNotifications>>['items'][number]

const KIND_ICON = { todo: <TodoMark />, reminder: <ReminderMark /> }

/**
 * Marks reminders read (or unread), then reloads the page and the counts. Through the outbox
 * (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
 */
function useMark() {
  return async (ids: number[] | 'all', read = true) => {
    try {
      if ((await enqueue({ kind: 'notifications-read', ids, read })) === 'queued')
        savedOffline(read ? 'Marked read on this device' : 'Marked unread on this device')
    } catch (e) {
      failed(e, "Couldn't update the reminders")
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

function RemindersPage() {
  const loaded = Route.useLoaderData()
  const today = loaded.today
  const items = useReadNow(loaded.items)
  const mark = useMark()
  const unread = items.filter((i) => !i.read).length

  return (
    <div>
      <PaneHeader title="Reminders" icon={<ReminderMark />}>
        {unread > 0 && (
          <InboxMarkAll onClick={() => void mark('all')} />
        )}
      </PaneHeader>
      <div className="page-column pb-[30vh]">
        {items.length === 0 && <Empty>Nothing came due in the last 30 days. To-dos with a time and what you asked to be reminded of show up here.</Empty>}
        <DayList items={items} today={today} row={(i) => <Row key={i.id} item={i} mark={mark} />} />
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

/** Whether it's what's open beside the list. */
function isBeside(item: Item, side: string) {
  if (item.side) return item.side === side
  const post = /^\/messages\/(\d+)$/.exec(item.url)?.[1]
  return post ? side.startsWith('thread:') && side.endsWith(`#m${post}`) : linkedNote(item.url)?.slug === side
}

function Row({ item, mark }: { item: Item; mark: (ids: number[], read?: boolean) => Promise<void> }) {
  const router = useRouter()
  const note = item.todo ? todoNote(item.todo) : null
  const settled = item.todo && item.todo.state !== 'open'
  const unread = !item.read
  const side = Route.useSearch({ select: (s) => s.side })
  const open = (e: React.MouseEvent) => {
    if (unread) void mark([item.id])
    if (item.side) openTodo(router, item.side, item.url, e)
    else void openNochaLink(router, item.url, e)
  }
  return (
    <div className="relative">
      <PageMenu title={item.title} actions={[markAction(unread, (read) => void mark([item.id], read))]}>
      {(ref, menuOpen) => (
      <a
        ref={ref}
        data-menu={menuOpen ? '' : undefined}
        aria-current={side && isBeside(item, side) ? 'true' : undefined}
        href={item.url}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
            if (unread) void mark([item.id])
            return
          }
          e.preventDefault()
          open(e)
        }}
        className={inboxRow}
      >
        <InboxRowBody
          icon={<span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4">{KIND_ICON[item.kind]}</span>}
          title={item.title}
          text={item.body}
          meta={note}
          time={item.time}
          isNew={unread}
          dim={!!settled}
        />
      </a>
      )}
      </PageMenu>
      <InboxRowMark isNew={unread} onMark={(read) => void mark([item.id], read)} />
    </div>
  )
}
