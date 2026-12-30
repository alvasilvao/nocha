import { Link, createFileRoute, useLoaderData, useNavigate, useRouter } from '@tanstack/react-router'
import { Copy, FileText, MessageSquare, SendHorizontal, SquarePen, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { DraftsMark } from '#/components/DraftsMark'
import { IconTile } from '#/components/IconTile'
import type { MenuModel } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { RowMenu, heldRow } from '#/components/RowMenu'
import { Button } from '#/components/ui/button'
import { deleteDrafts, getDrafts, sendDraft, undoDeleteDrafts } from '#/functions/threads'
import type { DraftSummary } from '#/functions/threads'
import { putNoteBack, saveQuote } from '#/functions/notes'
import { changeKey } from '#/lib/change-key'
import { noteSlug } from '#/lib/note-links'
import { failed } from '#/lib/notice'
import { dropDraft, useStuckDrafts } from '#/lib/unsent-notes'
import type { StuckDraft } from '#/lib/unsent-notes'
import { cn } from '#/lib/utils'
import { channelLink } from '#/lib/channel-link'
import { useChannelNamed } from '#/hooks/use-channel-named'

// Drafts: every reply typed in a thread and not sent, from any device, the latest
// first; above them, text written in a note on this device that couldn't be saved by itself (lib/unsent-notes.ts). A row opens the thread with the draft in its reply box; its menu (⋯, a long-press, a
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
  const stuck = useStuckDrafts()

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
      <PaneHeader title="Drafts" icon={<DraftsMark />}>
        {drafts.length > 1 && (
          <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => remove()}>
            Delete all
          </Button>
        )}
      </PaneHeader>
      <div className="page-column pb-[30vh]">
        {stuck.length > 0 && (
          <section className="divide-y border-b" aria-label="Not saved in its note">
            {stuck.map((d) => (
              <StuckRow key={d.id} d={d} />
            ))}
          </section>
        )}
        {drafts.length === 0 && stuck.length === 0 && <Empty>No drafts. A reply you start in a thread and don't send waits here.</Empty>}
        <div className="divide-y">
          {drafts.map((d) => (
            <DraftRow key={d.postId} d={d} onDelete={() => remove([d.postId])} />
          ))}
        </div>
      </div>
    </div>
  )
}

/** Text for a note, waiting for me: the note is gone, or changed on the same lines. */
function StuckRow({ d }: { d: StuckDraft }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const title = d.id.split('/').pop()!
  const there = useLoaderData({ from: '__root__', select: (r) => r.notesTree.notes.some((n) => n.id === d.id) })
  const drop = (said: string) => {
    const undo = dropDraft(d.id)
    toast(said, { icon: '🗑️', duration: 8000, action: { label: 'Undo', onClick: undo } })
  }
  const toToday = async () => {
    setBusy(true)
    try {
      const r = await saveQuote({ data: { text: `**${title}**\n\n${d.body}`, key: changeKey() } })
      if (!r.ok) throw new Error(r.error)
      dropDraft(d.id)
      toast('Added to today’s note', { icon: '📝' })
    } catch (e) {
      failed(e, 'Couldn’t add it to today’s note')
    } finally {
      setBusy(false)
    }
  }
  const putBack = async () => {
    setBusy(true)
    try {
      const r = await putNoteBack({ data: { id: d.id, body: d.body } })
      if (!r.ok) throw new Error(r.error)
      dropDraft(d.id)
      toast(`“${title}” is back, with what you typed`, {
        icon: '📝',
        action: { label: 'Open', onClick: () => void navigate({ to: '/notes/$', params: { _splat: noteSlug(r.id) }, search: {} }) },
      })
    } catch (e) {
      failed(e, 'Couldn’t put the note back')
    } finally {
      setBusy(false)
    }
  }
  const copy = () =>
    navigator.clipboard.writeText(d.body).then(
      () => toast('Copied', { icon: '📋' }),
      (e: unknown) => failed(e, 'Couldn’t copy it'),
    )
  // What its buttons do.
  const model: MenuModel = {
    title,
    actions: [
      ...(there
        ? [{ label: 'Open, to choose a version', icon: <FileText />, onSelect: () => void navigate({ to: '/notes/$', params: { _splat: noteSlug(d.id) }, search: {} }) }]
        : [
            { label: 'Put the note back', icon: <FileText />, onSelect: () => void (busy || putBack()) },
            { label: 'Add to today’s note', icon: <SquarePen />, onSelect: () => void (busy || toToday()) },
          ]),
      { label: 'Copy', icon: <Copy />, onSelect: () => void copy() },
      { label: 'Delete', icon: <Trash2 />, destructive: true, onSelect: () => drop('Text deleted') },
    ],
    remind: null,
  }
  return (
    <RowMenu<HTMLDivElement> model={model}>
    {(ref, menuOpen) => (
    <div ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'space-y-2 px-4 py-3 md:px-5')}>
      <div className="leading-snug font-medium">{title}</div>
      <p className="text-xs text-muted-foreground">Written on this device, not saved. {d.why}.</p>
      <p className="line-clamp-4 text-sm leading-snug whitespace-pre-wrap">{d.body}</p>
      <div className="flex flex-wrap gap-2">
        {there ? (
          <Button asChild size="sm">
            <Link to="/notes/$" params={{ _splat: noteSlug(d.id) }} search={{}}>
              Open, to choose a version
            </Link>
          </Button>
        ) : (
          <>
            <Button size="sm" disabled={busy} onClick={() => void putBack()}>
              Put the note back
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void toToday()}>
              Add to today’s note
            </Button>
          </>
        )}
        <Button size="sm" variant="outline" onClick={() => void copy()}>
          Copy
        </Button>
        <Button size="sm" variant="ghost" onClick={() => drop('Text deleted')}>
          Delete
        </Button>
      </div>
    </div>
    )}
    </RowMenu>
  )
}

function DraftRow({ d, onDelete }: { d: DraftSummary; onDelete: () => void }) {
  const named = useChannelNamed()
  const router = useRouter()
  const navigate = useNavigate()
  const open = () => navigate({ ...channelLink(d.channel.name, d.postId), state: { from: 'drafts' } })
  const send = async () => {
    try {
      const r = await sendDraft({ data: d.postId })
      if (r.error) toast.error(r.error)
      else toast(`Sent in ${named(d.channel.name)}`, { icon: '➤', action: { label: 'Open', onClick: open } })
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
      { label: 'Send now', icon: <SendHorizontal />, hint: `As your reply in ${named(d.channel.name)}`, onSelect: send },
      { label: 'Delete draft', icon: <Trash2 />, onSelect: onDelete, destructive: true },
    ],
    remind: null,
  }

  return (
    <div className="group relative has-[[data-state=open]]:bg-muted/50">
      <RowMenu<HTMLAnchorElement> model={model}>
      {(ref, menuOpen, more) => (
      <>
      <Link
        ref={ref}
        data-menu={menuOpen ? '' : undefined}
        {...channelLink(d.channel.name, d.postId)}
        state={{ from: 'drafts' }}
        className={cn(heldRow, 'flex items-start gap-3 py-3 pr-12 pl-4 transition-colors hover:bg-muted/50 md:pl-5')}
      >
        <IconTile icon={d.channel.icon} size="sm" seed={d.channel.id} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate leading-snug font-medium">{d.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{d.when}</span>
          </span>
          <span className="line-clamp-2 text-sm leading-snug text-foreground">{d.text}</span>
          <span className="text-xs text-muted-foreground">{named(d.channel.name)}</span>
        </span>
      </Link>
      <div className="absolute top-2 right-2 md:right-3">{more}</div>
      </>
      )}
      </RowMenu>
    </div>
  )
}
