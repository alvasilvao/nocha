// "Ask Tutor…" at the bottom of a DM with an agent (lib/dm.ts): my question becomes a post there
// and the agent answers in its thread, which opens. The draft waits in this browser
// (iOS suspending the app) until it's sent.
import { sendKeys } from '#/lib/change-key'
import { spaceKey } from '#/lib/space'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Composer } from '#/components/Composer'
import { useTypeToStart } from '#/hooks/use-type-to-start'
import { ask } from '#/functions/agent'
import { afterSend } from '#/lib/after-send'
import { keepLocal } from '#/lib/keep-local'
import { failed } from '#/lib/notice'
import { DM_CHANNEL } from '#/lib/dm'
import { pastedWords } from '#/lib/pasted'

// The default agent's DM keeps the key it had before other agents had DMs, so a draft there isn't lost.
const draftKey = (channel: string) => spaceKey(channel === DM_CHANNEL ? 'nocha:ask-claude-draft' : `nocha:ask-draft:${channel}`)

/** Puts a question in the DM's box, after what's typed there: the box reads it when it starts. */
export function suggestQuestion(channel: string, question: string) {
  const typed = localStorage.getItem(draftKey(channel))?.trim()
  keepLocal(draftKey(channel), typed ? `${typed}\n${question}` : question)
}

/** channel: the DM; who: its agent's name; threadOpen: over the DM, so letters typed on the page are its reply box's. */
export function AskBox({ channel, who, threadOpen, onAsked }: { channel: string; who: string; threadOpen: boolean; onAsked: (postId: number) => void }) {
  const router = useRouter()
  const DRAFT_KEY = draftKey(channel)
  const ta = useRef<HTMLTextAreaElement>(null)
  useTypeToStart(ta, !threadOpen)
  const [text, setTextState] = useState(() => (typeof window === 'undefined' ? '' : (localStorage.getItem(DRAFT_KEY) ?? '')))
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (text) keepLocal(DRAFT_KEY, text)
    else localStorage.removeItem(DRAFT_KEY)
  }, [text, DRAFT_KEY])

  const [keys] = useState(sendKeys)
  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      const r = await ask({ data: { text: body, channel, pasted: pastedWords('', body) || undefined, key: keys.of(`${channel} ${body}`) } })
      keys.sent()
      setTextState((t) => afterSend(t, body))
      // The kept copy too: this box may be gone by now.
      const rest = afterSend(localStorage.getItem(DRAFT_KEY) ?? '', body)
      if (rest) keepLocal(DRAFT_KEY, rest)
      else localStorage.removeItem(DRAFT_KEY)
      if (r.error) toast.error(r.error)
      await router.invalidate()
      onAsked(r.id)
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
      setText={setTextState}
      placeholder={`Ask ${who}…`}
      send="Ask"
      sending={sending}
      onSend={send}
      voice={{ id: 'ask-claude', label: 'your question' }}
    />
  )
}
