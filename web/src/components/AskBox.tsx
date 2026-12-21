// "Ask Assistant…" at the bottom of the DM with the default agent (lib/dm.ts): my question becomes
// a post there and the agent answers in its thread, which opens. The draft waits in this browser
// (iOS suspending the app) until it's sent.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Composer } from '#/components/Composer'
import { ask } from '#/functions/agent'
import { failed } from '#/lib/notice'
import { useAssistant } from '#/hooks/use-assistant'

const DRAFT_KEY = 'nocha:ask-claude-draft'

export function AskBox({ onAsked }: { onAsked: (postId: number) => void }) {
  const router = useRouter()
  const assistant = useAssistant()
  const ta = useRef<HTMLTextAreaElement>(null)
  const [text, setTextState] = useState(() => (typeof window === 'undefined' ? '' : (localStorage.getItem(DRAFT_KEY) ?? '')))
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (text) localStorage.setItem(DRAFT_KEY, text)
    else localStorage.removeItem(DRAFT_KEY)
  }, [text])

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      const r = await ask({ data: body })
      setTextState('')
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
      placeholder={`Ask ${assistant.label}…`}
      send="Ask"
      sending={sending}
      onSend={send}
      voice={{ id: 'ask-claude', label: 'your question' }}
    />
  )
}
