// A thread's reply box, with its draft (use-draft.ts) and the 🎤.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Composer } from '#/components/Composer'
import { quoteKey } from '#/components/threads/open-thread'
import { useDraft } from '#/components/threads/use-draft'
import { postReply } from '#/functions/threads'
import type { Mentionable } from '#/lib/mentions'
import { failed } from '#/lib/notice'

export function ReplyBox({
  postId,
  noteId,
  draft,
  agents,
  onSent,
  inline,
}: {
  postId: number
  noteId: string
  draft: string | null
  agents: Mentionable[]
  onSent: () => void
  /** On a card (CardReply.tsx), not along the bottom of the thread: opened to write in, so it has the cursor. */
  inline?: boolean
}) {
  const router = useRouter()
  const ta = useRef<HTMLTextAreaElement>(null)
  const { text, setText, sendWith } = useDraft(postId, draft, ta)
  const [sending, setSending] = useState(false)

  // From an item's 💬: quote it and put the cursor after it.
  useEffect(() => {
    const quote = sessionStorage.getItem(quoteKey(postId))
    if (!quote) return
    sessionStorage.removeItem(quoteKey(postId))
    setText((t) => `> ### ${quote}\n${t}`)
    setTimeout(() => {
      const el = ta.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 50)
  }, [postId, setText])

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      let error: string | null = null
      await sendWith(body, async () => {
        error = (await postReply({ data: { postId, text: body } })).error
      })
      if (error) toast.error(error)
      onSent()
      router.invalidate()
    } catch (e) {
      failed(e)
    } finally {
      setSending(false)
    }
  }

  return (
    <Composer
      ta={ta}
      text={text}
      setText={setText}
      placeholder="Reply…"
      send="Send"
      sending={sending}
      onSend={send}
      voice={{ id: noteId, label: 'this thread' }}
      postId={postId}
      agents={agents}
      inline={inline}
    />
  )
}
