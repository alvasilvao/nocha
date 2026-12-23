import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { MessageSquare, MoreHorizontal, SendHorizontal, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuModel, MenuView } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { useLongPress } from '#/hooks/use-long-press'
import { deleteDrafts, getDrafts, sendDraft, undoDeleteDrafts } from '#/functions/threads'
import type { DraftSummary } from '#/functions/threads'
import { failed } from '#/lib/notice'

// Drafts: every reply typed in a thread and not sent, from any device, the latest
// first. A row opens the thread with the draft in its reply box; its menu (⋯, a long-press, a
// right-click) also sends it as it is or deletes it. Delete and Delete all can be undone from the
// toast. Data: server/drafts.server.ts.
export const Route = createFileRoute('/drafts')({
  loader: () => getDrafts(),
  head: () => ({ meta: [{ title: 'Drafts · Nocha' }] }),
  component: DraftsPage,
})


function DraftsPage() {
  const router = useRouter()
  const drafts = Route.useLoaderData()

  /** Deletes these drafts (all of them with no ids), with Undo in the toast. */
  const remove = async (postIds?: number[]) => {
    let gone
    try {
      gone = await deleteDrafts({ data: { postIds } })
    } catch (e) {
      failed(e)
      return
    }
    router.invalidate()
    if (gone.length === 0) return
    toast(gone.length === 1 ? 'Draft deleted' : `${gone.length} drafts deleted`, {
      icon: '🗑️',
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: async () => {
          try {
            await undoDeleteDrafts({ data: gone })
          } catch (e) {
            failed(e)
          }
          router.invalidate()
        },
      },
    })
  }

  return (
    <div>
      <PaneHeader title="Drafts">
        {drafts.length > 1 && (
          <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => remove()}>
            Delete all
          </Button>
        )}
      </PaneHeader>
      <div className="pb-[30vh]">
        {drafts.length === 0 && <Empty>No drafts. A reply you start in a thread and don't send waits here.</Empty>}
        <div className="divide-y">
          {drafts.map((d) => (
            <DraftRow key={d.postId} d={d} onDelete={() => remove([d.postId])} />
          ))}
        </div>
      </div>
    </div>
  )
}

function DraftRow({ d, onDelete }: { d: DraftSummary; onDelete: () => void }) {
  const router = useRouter()
  const navigate = useNavigate()
  // The menu: a sheet from the bottom on a phone (long-press, ⋯), at the pointer with a mouse.
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const [sheet, setSheet] = useState<MenuView | null>(null)
  const ref = useLongPress<HTMLAnchorElement>((_link, _target, p) => (p.mouse ? setAt(p) : setSheet('main')))
  const close = () => {
    setAt(null)
    setSheet(null)
  }

  const open = () => navigate({ to: '/c/$channel/{-$thread}', params: { channel: d.channel.name, thread: String(d.postId) }, state: { from: 'drafts' } })
  const send = async () => {
    try {
      const r = await sendDraft({ data: d.postId })
      if (r.error) toast.error(r.error)
      else toast(`Sent in #${d.channel.name}`, { icon: '➤', action: { label: 'Open', onClick: open } })
    } catch (e) {
      failed(e)
    }
    router.invalidate()
  }

  const model: MenuModel = {
    title: d.title,
    subtitle: d.text,
    actions: [
      { label: 'Open thread', icon: <MessageSquare />, onSelect: open },
      { label: 'Send now', icon: <SendHorizontal />, hint: `As your reply in #${d.channel.name}`, onSelect: send },
      { label: 'Delete draft', icon: <Trash2 />, onSelect: onDelete, destructive: true },
    ],
    remind: null,
  }

  return (
    <div className="group relative has-[[data-state=open]]:bg-muted/50">
      <Link
        ref={ref}
        to="/c/$channel/{-$thread}"
        params={{ channel: d.channel.name, thread: String(d.postId) }}
        state={{ from: 'drafts' }}
        className="flex items-start gap-3 py-3 pr-12 pl-4 transition-colors hover:bg-muted/50 data-[pressed]:bg-muted/80 md:pl-5"
      >
        <IconTile icon={d.channel.icon} size="sm" seed={d.channel.id} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate leading-snug font-medium">{d.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{d.when}</span>
          </span>
          <span className="line-clamp-2 text-sm leading-snug text-foreground">{d.text}</span>
          <span className="text-xs text-muted-foreground">#{d.channel.name}</span>
        </span>
      </Link>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Draft actions"
        className="absolute top-2 right-2 size-8 text-muted-foreground md:right-3"
        onClick={() => setSheet('main')}
      >
        <MoreHorizontal />
      </Button>
      <MessageSheet model={model} open={sheet !== null} view={sheet ?? 'main'} onClose={close} />
      {sheet === null && <PointMenu model={model} at={at} onClose={close} onView={setSheet} />}
    </div>
  )
}
