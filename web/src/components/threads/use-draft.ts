import { spaceKey } from '#/lib/space'
import { useCallback, useEffect, useRef, useState } from 'react'
import { saveThreadDraft } from '#/functions/threads'
import { afterSend } from '#/lib/after-send'
import { keepLocal } from '#/lib/keep-local'

/** A draft reply typed here and not saved in Nocha yet (older Nochas kept every draft here). */
const draftKey = (postId: number) => spaceKey(`nocha:thread-draft:${postId}`)

/** How long after the last keystroke the draft is saved in Nocha. */
const DRAFT_SAVE_MS = 800

/** What's typed in a thread's reply box (`ta`), kept as its draft. `draft`: what Nocha has. */
export function useDraft(postId: number, draft: string | null, ta: React.RefObject<HTMLTextAreaElement | null>) {
  // The draft is kept in Nocha, so every device has it (Drafts in the sidebar). What's typed and
  // not saved there yet waits in this browser (localStorage: iOS suspending the app, no connection)
  // and goes to Nocha the next time this box opens. `saved` is what Nocha has.
  const saved = useRef(draft ?? '')
  const [text, setTextState] = useState(() =>
    typeof window === 'undefined' ? (draft ?? '') : (localStorage.getItem(draftKey(postId)) ?? draft ?? ''),
  )
  const textRef = useRef(text)
  textRef.current = text
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Saves run one after another, so an older text never lands after a newer one.
  const saving = useRef<Promise<void>>(Promise.resolve())

  // While a reply goes out, what's in the box waits in this browser: a draft saved now would hold the reply too.
  const sendingRef = useRef(false)

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (sendingRef.current) return saving.current
    saving.current = saving.current.then(async () => {
      const body = textRef.current
      if (body === saved.current || sendingRef.current) return
      try {
        await saveThreadDraft({ data: { postId, text: body } })
        saved.current = body
        if (textRef.current === body) localStorage.removeItem(draftKey(postId))
      } catch {
        // Kept in this browser; tried again on the next change or the next time the box opens.
      }
    })
    return saving.current
  }, [postId])

  useEffect(() => {
    if (text === saved.current) localStorage.removeItem(draftKey(postId))
    else {
      keepLocal(draftKey(postId), text)
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, DRAFT_SAVE_MS)
    }
  }, [text, postId, flush])

  // Leaving (the app goes to the background, the thread closes): save now, not in a moment.
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && void flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      void flush()
    }
  }, [flush])

  // Changed on another device (typed there, or sent): take it, unless something's being typed here.
  useEffect(() => {
    const d = draft ?? ''
    if (d === saved.current) return
    const idle = textRef.current === saved.current && !localStorage.getItem(draftKey(postId)) && document.activeElement !== ta.current
    if (!idle) return
    saved.current = d
    setTextState(d)
  }, [draft, postId, ta])

  /** Sends what's in the box: `post` gets it. Sent, it leaves the box; what was typed meanwhile stays. */
  const sendWith = async (body: string, post: () => Promise<void>) => {
    sendingRef.current = true
    // A draft save still on its way mustn't bring the draft back after the reply (which removes it).
    clearTimeout(timer.current)
    await saving.current
    try {
      await post()
      saved.current = ''
      setTextState((t) => afterSend(t, body))
      // Here too, for the draft: the thread may be closed by now.
      textRef.current = afterSend(textRef.current, body)
      if (textRef.current) keepLocal(draftKey(postId), textRef.current)
      else localStorage.removeItem(draftKey(postId))
    } finally {
      sendingRef.current = false
      void flush()
    }
  }

  return { text, setText: setTextState, sendWith }
}
