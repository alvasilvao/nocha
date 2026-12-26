// Reply on a card of Catch up: 💬 under a post opens its thread's reply box right there, with the
// thread's draft. The answer comes in Threads, as to any reply.
import { MessageSquare } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { ReplyBox } from '#/components/threads/ReplyBox'
import { Button } from '#/components/ui/button'
import { getThread } from '#/functions/threads'
import type { ThreadPage } from '#/functions/threads'
import { failed } from '#/lib/notice'
import { threadNoteOf } from '#/lib/thread-note'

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
        {sent && (
          <span role="status">
            Sent ·{' '}
            <button type="button" className="text-primary hover:underline" onClick={onOpenThread}>
              Open thread
            </button>
          </span>
        )}
      </div>
      {thread && (
        <>
          <ReplyBox
            inline
            postId={thread.post.id}
            noteId={threadNoteOf(thread.post)}
            draft={thread.draft}
            agents={thread.mentionable}
            onSent={() => {
              setThread(null)
              setSent(true)
            }}
          />
          {!thread.botAnswers && (
            <p className="mt-1 text-xs text-muted-foreground">
              Your own note on this post: nobody answers here.{thread.mentionable.length > 0 && ' Type @ to ask an agent.'}
            </p>
          )}
        </>
      )}
    </div>
  )
}
