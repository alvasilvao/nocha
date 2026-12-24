// The agent's mark on a message of mine: one emoji among its reactions, for how answering it goes
// (server/answers.server.ts, agentMarks). Not a reaction of mine: grey, and only ⚠️ can be pressed.
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { retryAnswer } from '#/functions/threads'
import { failed } from '#/lib/notice'
import type { AgentMark as Mark } from '#/server/answers.server'
import { useParts } from '#/styles'

const MARKS: Record<Mark, { emoji: string; label: string }> = {
  queued: { emoji: '⏳', label: 'Waiting for a free slot' },
  working: { emoji: '👀', label: 'Seen, working on it' },
  done: { emoji: '✅', label: 'Done' },
  'needs-me': { emoji: '✋', label: 'Waiting for your answer' },
  failed: { emoji: '⚠️', label: 'Couldn’t answer: try again' },
}

export function AgentMark({ messageId, mark }: { messageId: number; mark: Mark }) {
  const router = useRouter()
  const ui = useParts()
  const [busy, setBusy] = useState(false)
  const { emoji, label } = MARKS[mark]
  if (mark !== 'failed')
    return (
      <span role="img" title={label} aria-label={label} className={ui.agentMark}>
        {emoji}
      </span>
    )
  const retry = async () => {
    setBusy(true)
    try {
      await retryAnswer({ data: messageId })
    } catch (e) {
      failed(e)
    }
    setBusy(false)
    router.invalidate()
  }
  return (
    <button type="button" onClick={retry} disabled={busy} title={label} aria-label={label} className={ui.agentMark}>
      {emoji}
    </button>
  )
}
