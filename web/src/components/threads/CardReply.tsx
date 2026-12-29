// Reply on a card of Catch up, with the thread's draft. A card with one post has the box along its bottom
// (CardReplyBar); with several, 💬 under each opens it there (CardReply), so it's clear which one it answers.
// A channel has the bar under its last post (ChannelReplyBar).
// The answer comes in Threads, as to any reply.
import { MessageSquare } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ReplyBox } from '#/components/threads/ReplyBox'
import { ReplyHint } from '#/components/threads/ReplyHint'
import { Button } from '#/components/ui/button'
import { getThread } from '#/functions/threads'
import { postDay, withoutDay } from '#/lib/post-title'
import type { ReplyTo, ThreadPage } from '#/functions/threads'
import { failed } from '#/lib/notice'
import { threadNoteOf } from '#/lib/thread-note'

const Sent = ({ onOpenThread }: { onOpenThread: () => void }) => (
  <span role="status">
    Sent ·{' '}
    <button type="button" className="text-primary hover:underline" onClick={onOpenThread}>
      Open thread
    </button>
  </span>
)

/**
 * The box from the start, without the cursor (no keyboard over the post). Give it the post's id as key.
 * `loaded`: its thread as the page came with it, so the box is there at once (asked again still: it may be older).
 * `named`: says which post it answers. `onWriting`: whether there's text in it.
 */
export function CardReplyBar({
  postId,
  loaded,
  onOpenThread,
  named = false,
  onWriting,
}: {
  postId: number
  loaded?: ReplyTo | null
  onOpenThread: () => void
  named?: boolean
  onWriting?: (writing: boolean) => void
}) {
  const [thread, setThread] = useState<ReplyTo | null | undefined>(loaded ?? undefined)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    let here = true
    getThread({ data: postId }).then(
      (t) => here && setThread(t),
      () => here && setThread((was) => was ?? null),
    )
    return () => {
      here = false
    }
  }, [postId])
  // Not loaded (offline): the button, which tries again and says why not.
  if (thread === null) return <CardReply postId={postId} onOpenThread={onOpenThread} />
  // Its place is kept while it loads, so the post doesn't move.
  if (!thread) return <div className={named ? 'h-[4.125rem]' : 'h-10'} />
  const title = withoutDay(thread.title ?? 'this post', postDay(thread.post)) // ?? an offline copy from before it was sent
  return (
    <div className="group/reply">
      {(sent || named) && (
        <p className="mb-1.5 truncate text-[13px]/5 text-muted-foreground">
          {sent ? <Sent onOpenThread={onOpenThread} /> : `${thread.answers ? 'Reply to' : 'Your note on'} “${title}”`}
        </p>
      )}
      <ReplyBox
        inline
        postId={thread.post.id}
        noteId={threadNoteOf(thread.post)}
        draft={thread.draft}
        agents={thread.mentionable}
        placeholder={thread.answers ? 'Reply…' : 'Your note on this post…'}
        onSent={() => setSent(true)}
        onWriting={onWriting}
      />
      {/* Only while I'm in the box: it's on the page all the time. */}
      <p className="mt-1 hidden text-xs text-muted-foreground group-focus-within/reply:block">
        <ReplyHint thread={thread} />
      </p>
    </div>
  )
}

/**
 * Under a channel's last post, to answer it. A post that comes in while I write (or have the cursor in
 * it) doesn't take the reply: it stays with the one it was for, and moves on once it's empty and left.
 */
export function ChannelReplyBar({ lastId, loaded, onOpenThread }: { lastId: number; loaded?: ReplyTo | null; onOpenThread: (postId: number) => void }) {
  const [postId, setPostId] = useState(lastId)
  const [writing, setWriting] = useState(false)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!writing && !focused) setPostId(lastId)
  }, [lastId, writing, focused])
  return (
    <div className="px-4 pt-3 md:px-5" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <CardReplyBar key={postId} postId={postId} loaded={loaded?.post.id === postId ? loaded : undefined} named onOpenThread={() => onOpenThread(postId)} onWriting={setWriting} />
    </div>
  )
}

export function CardReply({ postId, onOpenThread }: { postId: number; onOpenThread: () => void }) {
  // The thread as it is when the box opens: its draft, who answers there, who @ can ask.
  const [thread, setThread] = useState<ThreadPage | null>(null)
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const toggle = async () => {
    if (thread) return setThread(null)
    setLoading(true)
    try {
      const t = await getThread({ data: postId })
      if (!t) return void toast.error('That post is gone')
      setSent(false)
      setThread(t)
    } catch (e) {
      failed(e, "Couldn't open the reply box")
    } finally {
      setLoading(false)
    }
  }

  return (
    // Its clicks aren't clicks on the post, which open the thread.
    <div className="mt-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1 text-[13px] text-muted-foreground">
        <Button variant="ghost" size="sm" className="-ml-2.5 text-[13px] font-normal" aria-expanded={!!thread} disabled={loading} onClick={() => void toggle()}>
          <MessageSquare className="size-3.5" /> {sent ? 'Reply again' : 'Reply'}
        </Button>
        {sent && <Sent onOpenThread={onOpenThread} />}
      </div>
      {thread && (
        <>
          <ReplyBox
            inline
            autoFocus
            postId={thread.post.id}
            noteId={threadNoteOf(thread.post)}
            draft={thread.draft}
            agents={thread.mentionable}
            onSent={() => {
              setThread(null)
              setSent(true)
            }}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            <ReplyHint thread={thread} />
          </p>
        </>
      )}
    </div>
  )
}
