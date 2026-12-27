// "Ask Tutor…" at the bottom of a DM with an agent (lib/dm.ts): my question becomes a post there
// and the agent answers in its thread, which opens. The draft waits in this browser
// (iOS suspending the app) until it's sent.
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

// The default agent's DM keeps the key it had before other agents had DMs, so a draft there isn't lost.
const draftKey = (channel: string) => (channel === DM_CHANNEL ? 'nocha:ask-claude-draft' : `nocha:ask-draft:${channel}`)

/** Puts a question in the DM's box, after what's typed there: the box reads it when it starts. */
export function suggestQuestion(channel: string, question: string) {
  const typed = localStorage.getItem(draftKey(channel))?.trim()
  keepLocal(draftKey(channel), typed ? `${typed}\n${question}` : question)
}

/** What New job on an agent starts the message to Nocha with. */
const STARTER = /^A new job for [^\n]*: ?$/
let focusNext = false

/** Before going to Nocha's DM to have an agent or a job made: its box gets the focus when it opens, and starts with
 *  `agent`'s name if one is given. What's typed there and not sent stays; an unused start is replaced. */
export function startAsking(agent?: string) {
  focusNext = true
  const typed = localStorage.getItem(draftKey(DM_CHANNEL)) ?? ''
  if (agent && (!typed.trim() || STARTER.test(typed))) keepLocal(draftKey(DM_CHANNEL), `A new job for ${agent}: `)
  else if (!agent && STARTER.test(typed)) localStorage.removeItem(draftKey(DM_CHANNEL))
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

  useEffect(() => {
    if (!focusNext || channel !== DM_CHANNEL) return
    focusNext = false
    ta.current?.focus()
    ta.current?.setSelectionRange(ta.current.value.length, ta.current.value.length)
  }, [channel])

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      const r = await ask({ data: { text: body, channel } })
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
