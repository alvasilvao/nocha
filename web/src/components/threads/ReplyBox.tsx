// A thread's reply box, with its draft (use-draft.ts) and the 🎤.
import { sendKeys } from '#/lib/change-key'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Composer } from '#/components/Composer'
import { quoteKey } from '#/components/threads/open-thread'
import { useDraft } from '#/components/threads/use-draft'
import { useTypeToStart } from '#/hooks/use-type-to-start'
import { postReply } from '#/functions/threads'
import type { Mentionable } from '#/lib/mentions'
import { failed } from '#/lib/notice'
import { pastedWords } from '#/lib/pasted'

export function ReplyBox({
  postId,
  noteId,
  draft,
  agents,
  onSent,
  inline,
  autoFocus,
  placeholder = 'Reply…',
  onWriting,
}: {
  postId: number
  noteId: string
  draft: string | null
  agents: Mentionable[]
  onSent: () => void
  /** On a card (CardReply.tsx), not along the bottom of the thread. */
  inline?: boolean
  autoFocus?: boolean
  placeholder?: string
  /** Whether there's text in it, as that changes. */
  onWriting?: (writing: boolean) => void
}) {
  const router = useRouter()
  const ta = useRef<HTMLTextAreaElement>(null)
  // Not on a card: the page has many.
  useTypeToStart(ta, !inline)
  const { text, setText, sendWith } = useDraft(postId, draft, ta)
  const [sending, setSending] = useState(false)
  const writing = !!text.trim()
  useEffect(() => onWriting?.(writing), [writing, onWriting])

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

  const [keys] = useState(sendKeys)
  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      let error: string | null = null
      await sendWith(body, async () => {
        error = (await postReply({ data: { postId, text: body, pasted: pastedWords('', body) || undefined, key: keys.of(body) } })).error
        keys.sent()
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
      placeholder={placeholder}
      send="Send"
      sending={sending}
      onSend={send}
      voice={{ id: noteId, label: 'this thread' }}
      postId={postId}
      agents={agents}
      inline={inline}
      autoFocus={autoFocus}
    />
  )
}
