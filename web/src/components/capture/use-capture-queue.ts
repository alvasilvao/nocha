// The captures waiting on this device (lib/voice-queue.ts): sending them, and saying where each went.
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { preview, toastCaptured } from '#/components/capture-toast'
import { MIN_BYTES, nothingHeard, refused, send } from '#/components/capture/send'
import type { Saved } from '#/components/capture/send'
import { useDms } from '#/hooks/use-assistant'
import { changeKey } from '#/lib/change-key'
import { dayNamed, dayOfDaily } from '#/lib/daily-name'
import { ymd } from '#/lib/dates'
import { errorText, isUnavailable } from '#/lib/errors'
import { noteSlug } from '#/lib/note-links'
import { savedOffline } from '#/lib/notice'
import { onReachable } from '#/lib/offline'
import { openThread as openThreadOver } from '#/lib/overlay'
import { addPending, adoptLeft, allPending, removePending } from '#/lib/voice-queue'
import type { Held, Pending } from '#/lib/voice-queue'
import type { VoiceTarget } from '#/lib/voice-target'
import { channelLink } from '#/lib/channel-link'

let localBusy = false
/** Runs fn unless another button or tab is already sending (then that one picks this up too). */
async function withQueueLock(fn: () => Promise<void>) {
  if (navigator.locks) return navigator.locks.request('nocha-voice-queue', { ifAvailable: true }, (lock) => (lock ? fn() : undefined))
  if (localBusy) return
  localBusy = true
  try {
    await fn()
  } finally {
    localBusy = false
  }
}

// How many wait, for every button: only one of them does the sending.
let pendingCount = 0
const watchers = new Set<() => void>()
const watchPending = (f: () => void) => {
  watchers.add(f)
  return () => void watchers.delete(f)
}
function setPending(n: number) {
  pendingCount = n
  for (const f of watchers) f()
}

/** `dailyFolder`: where the daily notes are. `setText`: the box's, for words that come back to it. */
export function useCaptureQueue(dailyFolder: string, setText: (next: (t: string) => string) => void) {
  const navigate = useNavigate()
  const router = useRouter()
  // A ref: `saved` stays the same as the channels load again, or what waits would be sent each time.
  const dms = useRef<{ id: string; label: string }[]>([])
  dms.current = useDms()
  const pending = useSyncExternalStore(watchPending, () => pendingCount, () => 0)
  const [sending, setSending] = useState(false)

  // A daily note is a post in the Journal; any other note opens on its page.
  const open = useCallback(
    (id: string) =>
      dayOfDaily(id, dailyFolder)
        ? navigate(channelLink('journal'))
        : navigate({ to: '/notes/$', params: { _splat: noteSlug(id) }, search: {} }),
    [navigate, dailyFolder],
  )

  /** Words that couldn't be saved go back in the box, ahead of anything typed since. */
  const putBack = useCallback((words: string, e: unknown) => {
    setText((t) => (t.trim() ? `${words}\n${t}` : words))
    toast.error(`Couldn’t save it: ${errorText(e)}. The text is back in the box.`)
  }, [setText])

  const saved = useCallback(
    (p: Pending, r: Saved) => {
      router.invalidate()
      const icon = p.wav ? '🎤' : '✏️'
      if (r.empty) return void nothingHeard()
      if (r.asked && r.postId) {
        const thread = r.postId
        const openThread = () => openThreadOver(router, r.id, thread)
        const agent = dms.current.find((d) => d.id === r.id)?.label ?? 'the agent'
        if (r.error) toast.error(`Asked, but ${agent} couldn’t start: ${r.error}`)
        // Asked just now: its thread opens. Sent late (it waited offline): a toast to open it.
        if (Date.now() - p.at < 15_000) return void openThread()
        return toast(`Sent to ${agent}`, { icon: '✨', description: preview(r.text), action: { label: 'Open', onClick: openThread } })
      }
      if (r.notAsked) toast('No agent to answer it, so it went in today', { icon: '✨' })
      // In the day's own note it's a line as any capture's: its toast, with Undo.
      if (p.to === 'append' && !(r.appended && r.line)) {
        // Words for a note's cursor, sent late: at the end of that note (or in today's, if it's gone).
        return toast(r.appended ? `Added to the end of “${p.title ?? 'the note'}”` : 'The note was gone: added to today', {
          icon,
          description: preview(r.text),
          action: { label: 'Open', onClick: () => open(r.id) },
        })
      }
      // Sent late (it waited offline) from another day: say which.
      const today = ymd(new Date())
      const day = dayNamed(r.id)
      toastCaptured(r, r.text, {
        icon,
        open: () => open(r.id),
        refresh: () => void router.invalidate(),
        day: day && day !== today ? day : undefined,
      })
    },
    [open, router],
  )

  /**
   * Sends everything waiting, oldest first. Stops at the first failure that may pass (offline, 5xx, 429).
   * One sender at a time across buttons and tabs (a Web Lock), so nothing is sent twice.
   */
  const flush = useCallback((background = false) => withQueueLock(async () => {
    setSending(true)
    try {
      await allPending().then(adoptLeft).catch((e: unknown) => console.warn('recordings left:', errorText(e)))
      // One at a time, re-reading the queue, so a capture added meanwhile goes out in this run.
      for (;;) {
        const queue = (await allPending().catch(() => [])).filter((x) => !x.held).sort((x, y) => x.at - y.at)
        setPending(queue.length)
        const p = queue[0]
        if (!p) break
        try {
          const r = await send(p)
          await removePending(p.id!)
          saved(p, r)
        } catch (e) {
          // One Nocha won't ever take: dropped, saying so (typed words go back in the box).
          if (refused(p, e)) {
            await removePending(p.id!)
            if (p.text !== undefined) putBack(p.text, e)
            else toast.error(`A recording couldn’t be used: ${errorText(e)}`)
            continue
          }
          if (isUnavailable(e)) {
            if (!background) savedOffline(p.wav ? 'The recording is kept' : 'Your note is kept')
          } else toast.error(`${errorText(e)}. It’s kept here and sent later.`, { id: 'capture-kept', icon: p.wav ? '🎤' : '✏️' })
          break
        }
      }
      setPending((await allPending().catch(() => [])).filter((x) => !x.held).length)
    } finally {
      setSending(false)
    }
  }), [saved, putBack])

  /** A recording, to be sent as a file: kept here until Nocha has it. */
  const keep = useCallback(
    // t: for append, the note it's added to. held: it's kept already, while it was being written out.
    async (wav: Blob, to: Exclude<Pending['to'], 'note'>, t?: VoiceTarget | null, held?: Held) => {
      if (wav.size < MIN_BYTES) return void nothingHeard()
      if (await held?.release()) return void flush()
      const p: Pending = { wav, to, at: Date.now(), key: held?.key ?? changeKey(), ...(to === 'append' && t ? { noteId: t.id, title: t.title } : {}) }
      try {
        await addPending(p)
      } catch {
        // No IndexedDB (private mode): send it directly, without the safety net.
        setSending(true)
        try {
          saved(p, await send(p))
        } catch (e) {
          toast.error(errorText(e))
        } finally {
          setSending(false)
        }
        return
      }
      flush()
    },
    [flush, saved],
  )

  // Waiting captures: on load, when the connection comes back or Nocha answers again (lib/offline.ts).
  useEffect(() => {
    const retry = () => void flush(true)
    retry()
    const stop = onReachable(retry)
    window.addEventListener('online', retry)
    // And by the clock: after a short outage nothing may say that Nocha answers again.
    const again = setInterval(() => document.visibilityState === 'visible' && void allPending().then((l) => void (l.some((p) => !p.held) && flush(true)), () => {}), 60_000)
    return () => {
      stop()
      clearInterval(again)
      window.removeEventListener('online', retry)
    }
  }, [flush])

  return { pending, sending, setSending, putBack, saved, flush, keep }
}

export type CaptureQueue = ReturnType<typeof useCaptureQueue>
