// Nocha's one way to jot something down, spoken or typed. One sheet (CaptureSheet): a box for the
// words, a mic that streams what you say into it, and where it goes: "Insert" (into the note, post or
// reply being edited, at its cursor: lib/voice-target.ts), "Today" (a `- HH:MM text` line in today's
// note), "Task" (a to-do; also when the words start with a to-do word, "task" unless nocha.toml says), "Ask" (a
// question for the default agent in its DM, as its "Ask Assistant…" box does; its thread opens; only when something
// answers, nocha.toml's reply). With an editor on screen, Insert is the big button; without one, Add to today.
//
// Two ways in: the mic (starts recording at once) and the + (`compose`: opens the box to type; on
// the phone, floating, it offers Voice or Text first: AddMenu). The + key, outside a text box, is the
// side panel's + (components/QuickSwitcher.tsx lists it).
// While recording, a place's button stops and saves in one tap; Stop instead puts the words in the
// box, to fix before saving. Once saved the sheet closes and a toast says where they went (Open, Undo).
//
// The live text is saved as it is when you stop. If the live stream fails (or saving it does), the
// recording goes the safe way instead, as a file. Recordings and typed words wait in the browser
// until Nocha has saved them (lib/voice-queue.ts), so nothing is lost without a connection; waiting
// ones are sent when Nocha is opened again. Words meant for an editor that can't be had then go at
// the end of its note once sent.
import { useLoaderData, useNavigate, useRouter } from '@tanstack/react-router'
import { openThread as openThreadOver } from '#/lib/overlay'
import { Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AddMenu } from '#/components/AddMenu'
import { MicButton } from '#/components/Voice'
import { CaptureSheet, joinWords } from '#/components/CaptureSheet'
import type { Primary, SaveTo, SheetState } from '#/components/CaptureSheet'
import { useRecorder } from '#/hooks/use-recorder'
import { LiveStream, NO_LIVE } from '#/lib/live'
import { noteSlug } from '#/lib/note-links'
import { postWav } from '#/lib/recorder'
import { appendDictation, saveCapture } from '#/functions/voice'
import { ask } from '#/functions/agent'
import { preview, toastCaptured } from '#/components/capture-toast'
import { useCurrentTarget } from '#/lib/voice-target'
import type { VoiceTarget } from '#/lib/voice-target'
import { addPending, allPending, removePending } from '#/lib/voice-queue'
import type { Pending } from '#/lib/voice-queue'
import { dailyNoteId, ymd } from '#/lib/dates'
import { errorText, isUnavailable } from '#/lib/errors'
import { savedOffline } from '#/lib/notice'
import { onReachable } from '#/lib/offline'
import { DM_CHANNEL } from '#/lib/dm'
import { useAssistant } from '#/hooks/use-assistant'

const MIN_BYTES = 44 + 19_200 // 0.4 s

type MicState = 'idle' | 'recording' | 'busy'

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
// asked: put to the default agent (postId: the question's post in its DM; error: its answer couldn't start). notAsked:
// a recording meant for Claude with nothing to answer it, so it went in today's note.
type Saved = {
  id: string
  line?: string
  text: string
  empty?: boolean
  task?: boolean
  appended?: boolean
  asked?: boolean
  postId?: number
  error?: string | null
  notAsked?: boolean
}

/** Asks Claude, answering as the capture route does for to=claude. */
const askNow = async (text: string): Promise<Saved> => {
  const r = await ask({ data: text })
  return { id: DM_CHANNEL, postId: r.id, error: r.error, text, asked: true }
}

const captureUrl = (p: Pending) =>
  `/api/voice/capture?to=${p.to}&at=${p.at}${p.noteId ? `&id=${encodeURIComponent(p.noteId)}` : ''}`

/**
 * A capture Nocha won't ever take, so it's dropped: a recording it refused (not a WAV, too long),
 * or words it answered with an error. Anything else (offline, restarting, 5xx, 429) may pass: it waits.
 */
const refused = (p: Pending, e: unknown) => {
  if (!p.wav) return !isUnavailable(e)
  const status = (e as { status?: number }).status ?? 0
  return status === 400 || status === 413 || status === 415
}

/**
 * Sends one waiting capture: a recording to the capture route (transcribed there), words to
 * saveCapture, or for append to the end of their note (today's, if it's gone).
 */
async function send(p: Pending): Promise<Saved> {
  if (p.wav) return (await postWav(captureUrl(p), p.wav)) as Saved
  const text = p.text ?? ''
  if (p.to === 'claude') return askNow(text)
  if (p.to === 'append' && p.noteId) {
    try {
      return { ...(await appendDictation({ data: { id: p.noteId, text } })), text, appended: true }
    } catch (e) {
      if (isUnavailable(e)) throw e
    }
  }
  return { ...(await saveCapture({ data: { to: p.to === 'task' ? 'task' : 'today', text, at: p.at } })), text }
}

/**
 * The capture button. `target`: the editor its "Insert" goes into; left out, the one last written in
 * (lib/voice-target.ts), if any is on screen. `floating`: the round one at the bottom right on a phone.
 * `compose`: a + that opens the box to type (the mic is in it); without, a mic that starts recording.
 */
export function CaptureButton({
  className,
  floating,
  target,
  compose,
}: {
  className?: string
  floating?: boolean
  target?: VoiceTarget | null
  compose?: boolean
}) {
  const current = useCurrentTarget()
  const dailyFolder = useLoaderData({ from: '__root__', select: (d) => d.dailyFolder ?? 'Daily' }) // ?? an offline copy from before [folders]
  // No voice key: no mic. The + still opens the box to type (?? an offline copy from before this).
  const voice = useLoaderData({ from: '__root__', select: (d) => d.voice ?? true })
  // Something answers questions: the sheet's Ask (?? an offline copy from before this).
  const canAsk = useLoaderData({ from: '__root__', select: (d) => d.runner ?? false })
  const assistant = useAssistant().label
  const here = target === undefined ? current : target
  // Where this capture goes by default: the big button in the sheet, and where it goes if it stops by itself.
  const [primary, setPrimary] = useState<Primary>('today')
  const primaryRef = useRef(primary)
  primaryRef.current = primary
  // The editor this capture may go into, fixed when the sheet opens (its cursor is marked then).
  const into = useRef<VoiceTarget | null>(null)
  const [intoTitle, setIntoTitle] = useState('')
  // The editor is today's daily note: "Insert" already puts the words in today, so no "Today" button.
  const [intoToday, setIntoToday] = useState(false)
  const navigate = useNavigate()
  const router = useRouter()
  const [pending, setPending] = useState(0)
  const [sending, setSending] = useState(false)
  // The sheet when not recording (while recording it follows the recorder). `watch` is the queued
  // capture it's waiting for; closed, results go back to toasts, as for captures sent late.
  const [sheet, setSheet] = useState<SheetState | null>(null)
  const watch = useRef<number | 'direct' | 'live' | null>(null)
  // The words in the box (typed, or spoken and stopped). Closed without saving, they stay for next time.
  const [text, setText] = useState('')
  // The live stream while recording, and its text so far.
  const live = useRef<LiveStream | null>(null)
  const [partial, setPartial] = useState('')
  // iOS only raises the keyboard for a focus made in the tap itself: this takes it until the box is up.
  const keyboard = useRef<HTMLInputElement>(null)

  // A daily note is a post in #daily; any other note opens on its page.
  const open = useCallback(
    (id: string) =>
      /^Daily\/[^/]+$/.test(id)
        ? navigate({ to: '/c/$channel', params: { channel: 'daily' } })
        : navigate({ to: '/notes/$', params: { _splat: noteSlug(id) }, search: {} }),
    [navigate],
  )

  const watching = (p: Pending | 'direct' | 'live') => watch.current !== null && watch.current === (typeof p === 'string' ? p : p.id)

  /** The editor's mark goes (the words went elsewhere, or nowhere). */
  const unmark = () => {
    into.current?.editor.current?.clearMark()
    into.current = null
  }

  /** Words that couldn't be saved go back in the box, ahead of anything typed since. */
  const putBack = useCallback((words: string, e: unknown) => {
    setText((t) => (t.trim() ? `${words}\n${t}` : words))
    toast.error(`Couldn’t save it: ${errorText(e)}. The text is back in the box.`)
  }, [])

  const saved = useCallback(
    (p: Pending, r: Saved, how?: 'direct' | 'live') => {
      router.invalidate()
      const icon = p.wav ? '🎤' : '✏️'
      const inSheet = watching(how ?? p)
      if (inSheet) watch.current = null
      if (r.empty) return inSheet ? setSheet({ stage: 'empty' }) : toast('Didn’t catch anything', { icon: '🎤' })
      if (inSheet) setSheet(null)
      if (r.asked && r.postId) {
        const thread = r.postId
        const openThread = () => openThreadOver(router, DM_CHANNEL, thread)
        if (r.error) toast.error(`Asked, but ${assistant} couldn’t start: ${r.error}`)
        // Asked just now: its thread opens. Sent late (it waited offline): a toast to open it.
        if (inSheet || Date.now() - p.at < 15_000) return void openThread()
        return toast(`Asked ${assistant}`, { icon: '✨', description: preview(r.text), action: { label: 'Open', onClick: openThread } })
      }
      if (r.notAsked) toast('Nothing answers questions here, so it went in today', { icon: '✨' })
      if (p.to === 'append') {
        // Words for a note's cursor, sent late: at the end of that note (or in today's, if it's gone).
        return toast(r.appended ? `Added to the end of “${p.title ?? 'the note'}”` : 'The note was gone: added to today', {
          icon,
          description: preview(r.text),
          action: { label: 'Open', onClick: () => open(r.id) },
        })
      }
      // Sent late (it waited offline) from another day: say which.
      const today = ymd(new Date())
      const day = r.id.split('/').pop()!
      const otherDay = !(day.startsWith(today) || !/^\d{4}-\d{2}-\d{2}$/.test(day))
      toastCaptured(r, r.text, {
        icon,
        open: () => open(r.id),
        refresh: () => void router.invalidate(),
        day: otherDay ? day : undefined,
      })
    },
    [open, router, assistant],
  )

  /**
   * Sends everything waiting, oldest first. Stops at the first failure that may pass (offline, 5xx, 429).
   * One sender at a time across buttons and tabs (a Web Lock), so nothing is sent twice.
   */
  const flush = useCallback(() => withQueueLock(async () => {
    setSending(true)
    try {
      // One at a time, re-reading the queue, so a capture added meanwhile goes out in this run.
      for (;;) {
        const queue = (await allPending().catch(() => [])).sort((x, y) => x.at - y.at)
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
            else if (watching(p)) {
              watch.current = null
              setSheet({ stage: 'error', message: `The recording couldn’t be used: ${errorText(e)}` })
            } else toast.error(`A recording couldn’t be used: ${errorText(e)}`)
            continue
          }
          if (watching(p)) {
            watch.current = null
            setSheet({ stage: 'offline' })
          } else if (isUnavailable(e)) savedOffline(p.wav ? 'The recording is kept' : 'Your note is kept')
          else toast.error(`${errorText(e)}. It’s kept here and sent later.`, { icon: p.wav ? '🎤' : '✏️' })
          break
        }
      }
      setPending((await allPending().catch(() => [])).length)
    } finally {
      setSending(false)
    }
  }), [saved, putBack])

  const keep = useCallback(
    // show: the sheet is following this one (false: it was closed meanwhile, results come as toasts).
    // t: for append, the note it's added to.
    async (wav: Blob, to: Exclude<Pending['to'], 'note'>, show = true, t?: VoiceTarget | null) => {
      if (wav.size < MIN_BYTES) return show && setSheet({ stage: 'empty' })
      if (show) setSheet({ stage: 'sending', to: to === 'append' ? 'here' : to })
      const p: Pending = { wav, to, at: Date.now(), ...(to === 'append' && t ? { noteId: t.id, title: t.title } : {}) }
      try {
        const id = await addPending(p)
        if (show) watch.current = id
      } catch {
        // No IndexedDB (private mode): send it directly, without the safety net.
        if (show) watch.current = 'direct'
        setSending(true)
        try {
          saved(p, await send(p), 'direct')
        } catch (e) {
          if (watch.current === 'direct') {
            watch.current = null
            setSheet({ stage: 'error', message: errorText(e) })
          } else toast.error(errorText(e))
        } finally {
          setSending(false)
        }
        return
      }
      flush()
    },
    [flush, saved],
  )

  /** The words, into the editor at its mark; its note's end if the editor is gone by now. */
  const place = async (t: VoiceTarget, words: string) => {
    const editor = t.editor.current
    if (editor) return editor.insertAtMark(words)
    try {
      await appendDictation({ data: { id: t.id, text: words } })
      toast(`Added to the end of “${t.title}”`, { icon: '✏️' })
    } catch (e) {
      // Offline: kept here, and sent to the end of the note once Nocha is back.
      if (isUnavailable(e)) {
        const kept = await addPending({ text: words, to: 'append', noteId: t.id, title: t.title, at: Date.now() }).then(
          () => true,
          () => false,
        )
        if (kept) return savedOffline(`The words for “${t.title}” are kept`)
      }
      navigator.clipboard?.writeText(words).catch(() => {})
      toast.error(`Couldn’t save the words: ${errorText(e)}. They’re on the clipboard.`)
    }
  }

  /** Words (typed, or written out already) to where they go: kept on the device until Nocha has them. */
  const saveText = async (words: string, to: SaveTo, t: VoiceTarget | null) => {
    if (to === 'here' && t) return place(t, words)
    const p: Pending = { text: words, to: to === 'here' ? 'today' : to, at: Date.now() }
    try {
      await addPending(p)
    } catch {
      // No IndexedDB (private mode): straight to Nocha; failing, back in the box.
      try {
        saved(p, await send(p))
      } catch (e) {
        putBack(words, e)
      }
      return
    }
    flush()
  }

  /**
   * "Insert" while recording: what was typed and the live text if the stream held up, else the
   * recording transcribed now; if that can't be done (offline), the recording waits here and goes at
   * the end of the note once sent.
   */
  const finishHere = async (wav: Blob, stream: LiveStream | null, typed: string) => {
    const t = into.current
    into.current = null
    if (!t) return finish(wav, 'today', stream, typed)
    if (wav.size < MIN_BYTES) {
      stream?.cancel()
      if (typed) return void (await place(t, typed))
      t.editor.current?.clearMark()
      return setSheet({ stage: 'empty' })
    }
    watch.current = 'live'
    setSheet({ stage: 'sending', to: 'here' })
    let words: string | null = null
    if (stream && !stream.failed) {
      try {
        words = (await stream.end()).trim()
      } catch (e) {
        console.warn('live dictation failed, sending the recording instead:', errorText(e))
      }
    } else stream?.cancel()
    if (words === null) {
      setSending(true)
      try {
        words = ((await postWav('/api/voice/transcribe', wav)) as { text: string }).text.trim()
      } catch (e) {
        console.warn('transcribing failed, keeping the recording:', errorText(e))
        if (typed) await place(t, typed)
        else t.editor.current?.clearMark()
        return keep(wav, 'append', watching('live'), t)
      } finally {
        setSending(false)
      }
    }
    const inSheet = watching('live')
    if (inSheet) watch.current = null
    const all = joinWords(typed, words)
    if (!all) {
      t.editor.current?.clearMark()
      return inSheet ? setSheet({ stage: 'empty' }) : toast('Didn’t catch anything', { icon: '🎤' })
    }
    if (inSheet) setSheet(null)
    await place(t, all)
  }

  /** Recording stopped by a place's button: typed words and the live text if the stream held up, else the file. */
  const finish = async (wav: Blob, to: SaveTo, stream: LiveStream | null, typed: string): Promise<void> => {
    if (to === 'here') return void (await finishHere(wav, stream, typed))
    unmark()
    // The words typed go on their own when the recording can't join them.
    const alone = () => typed && void saveText(typed, to, null)
    if (wav.size < MIN_BYTES && typed) {
      stream?.cancel()
      alone()
      return setSheet(null)
    }
    if (wav.size < MIN_BYTES || !stream || stream.failed) {
      stream?.cancel()
      alone()
      return void (await keep(wav, to))
    }
    const at = Date.now()
    watch.current = 'live'
    setSheet({ stage: 'sending', to })
    let words: string
    try {
      words = (await stream.end()).trim()
    } catch (e) {
      console.warn('live capture failed, sending the recording instead:', errorText(e))
      alone()
      return void (await keep(wav, to, watching('live')))
    }
    const all = joinWords(typed, words)
    if (!all) {
      if (watching('live')) {
        watch.current = null
        setSheet({ stage: 'empty' })
      }
      return
    }
    try {
      const r = to === 'claude' ? await askNow(all) : { ...(await saveCapture({ data: { to, text: all, at } })), text: all }
      saved({ wav, to, at }, r, 'live')
    } catch (e) {
      console.warn('saving the live capture failed, sending the recording instead:', errorText(e))
      alone()
      keep(wav, to, watching('live'))
    }
  }

  const endLive = () => {
    const stream = live.current
    live.current = null
    return stream
  }

  // Stopped by itself (page hidden, 10 min) or the button went away: kept on the device first, as a
  // file (the page may be about to sleep or go), not left waiting for the live text. Meant for an
  // editor, it goes at the end of its note. Words typed stay in the box.
  const stoppedAlone = (wav: Blob) => {
    endLive()?.cancel()
    const t = into.current
    unmark()
    if (primaryRef.current === 'here' && t) keep(wav, 'append', true, t)
    else keep(wav, primaryRef.current === 'here' ? 'today' : primaryRef.current)
  }
  const rec = useRecorder({ onStop: stoppedAlone, onUnmount: stoppedAlone })

  // Waiting captures: on load, when the connection comes back or Nocha answers again (lib/offline.ts).
  useEffect(() => {
    flush()
    const stop = onReachable(flush)
    window.addEventListener('online', flush)
    return () => {
      stop()
      window.removeEventListener('online', flush)
    }
  }, [flush])

  /** The sheet opens for a new capture: the editor on screen (if any) is marked, for Insert. */
  const begin = () => {
    // One still being sent reports back with a toast; the sheet is this one's now.
    watch.current = null
    into.current = here
    setIntoTitle(here?.title ?? '')
    setIntoToday(here?.id === dailyNoteId(dailyFolder))
    here?.editor.current?.markInsert()
    const p: Primary = here ? 'here' : 'today'
    setPrimary(p)
    primaryRef.current = p
  }

  /** The + : the box, to type. */
  const write = () => {
    if (rec.phase !== 'idle') return
    keyboard.current?.focus()
    begin()
    setSheet({ stage: 'compose' })
  }

  // The + key, outside a text box: the + (only the side panel's, so the box opens once; the phone's
  // floating one is hidden on a wide screen).
  const writeRef = useRef(write)
  writeRef.current = write
  useEffect(() => {
    if (!compose || floating) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '+' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const t = e.target
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      // A dialog open (the switcher, another sheet): left alone.
      if (document.querySelector('[role=dialog]')) return
      e.preventDefault()
      writeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [compose, floating])

  /** The mic: starts recording (from the box, its words go after what's typed); recording, stops and saves. */
  const record = async () => {
    if (rec.phase === 'recording') return stopTo(primaryRef.current)
    if (rec.phase !== 'idle') return
    const fromBox = sheet?.stage === 'compose'
    if (!fromBox) {
      begin()
      setSheet(null)
    }
    setPartial('')
    const stream = new LiveStream(primaryRef.current === 'here' ? 'note' : 'capture', setPartial)
    live.current = stream
    try {
      await rec.start({ onPcm: (pcm) => stream.push(pcm) })
    } catch (e) {
      endLive()?.cancel()
      // From the box: it stays open, to type instead.
      if (fromBox) return void toast.error(errorText(e), { icon: '🎤' })
      unmark()
      setSheet({ stage: 'error', message: errorText(e) })
    }
  }

  /** A place's button while recording: stop, and save it all there. */
  const stopTo = (to: SaveTo) => {
    const typed = text.trim()
    setText('')
    const wav = rec.stop()
    const stream = endLive()
    if (wav) return void finish(wav, to, stream, typed)
    stream?.cancel()
    const t = into.current
    into.current = null
    if (typed) {
      if (to !== 'here') t?.editor.current?.clearMark()
      saveText(typed, to, t)
    } else t?.editor.current?.clearMark()
    setSheet(null)
  }

  /** Stop: the words go in the box, to fix before saving. */
  const stopToBox = async () => {
    const wav = rec.stop()
    const stream = endLive()
    if (!wav || wav.size < MIN_BYTES) {
      stream?.cancel()
      setPartial('')
      return setSheet({ stage: 'compose' })
    }
    setSheet({ stage: 'writing' })
    let words: string | null = null
    if (stream && !stream.failed) {
      try {
        words = (await stream.end()).trim()
      } catch (e) {
        console.warn('live dictation failed, writing out the recording instead:', errorText(e))
      }
    } else stream?.cancel()
    if (words === null) {
      setSending(true)
      try {
        words = ((await postWav('/api/voice/transcribe', wav)) as { text: string }).text.trim()
      } catch (e) {
        // Not lost: the recording waits here and goes where the big button says once sent.
        const t = into.current
        if (primaryRef.current === 'here' && t) keep(wav, 'append', false, t)
        else keep(wav, 'today', false)
        const goes = t && primaryRef.current === 'here' ? `at the end of “${t.title}”` : 'to today'
        if (isUnavailable(e)) savedOffline(`The recording is kept and goes ${goes}`)
        else toast.error(`Couldn’t write it out: ${errorText(e)}. The recording is kept and goes ${goes} once sent.`)
      } finally {
        setSending(false)
      }
    }
    if (words) setText((t) => joinWords(t, words))
    setPartial('')
    setSheet((s) => (s?.stage === 'writing' ? { stage: 'compose' } : s))
  }

  /** A place's button with the box open, not recording: the words go there, the sheet closes at once. */
  const saveTyped = (to: SaveTo) => {
    const words = text.trim()
    if (!words) return
    setText('')
    setSheet(null)
    const t = into.current
    into.current = null
    if (to !== 'here') t?.editor.current?.clearMark()
    saveText(words, to, t)
  }

  const close = () => {
    watch.current = null // a result still on its way comes as a toast
    unmark()
    setSheet(null)
  }

  const say = voice ? 'Write or speak' : 'Write'
  const label = compose
    ? here
      ? `${say}: add note to “${here.title}”, to today, a task${canAsk ? `, or ask ${assistant}` : ''}`
      : `${say}: to today, a task${canAsk ? `, or ask ${assistant}` : ''}`
    : here
      ? `Voice: add note to “${here.title}”, or to today`
      : 'Voice note to today, or a task'
  const state: MicState = rec.phase === 'recording' ? 'recording' : rec.phase === 'starting' ? 'busy' : 'idle'
  const fullLabel = `${label}${pending ? ` (${pending} waiting to send)` : sending ? ' (sending…)' : ''}`
  if (!voice && !compose) return null
  return (
    <>
      {compose && floating && voice ? (
        <AddMenu state={state} record={() => void record()} write={write} label={fullLabel} badge={pending} />
      ) : (
        <MicButton
          state={state}
          icon={compose ? <Plus /> : undefined}
          onClick={() => (compose && state === 'idle' ? write() : void record())}
          label={fullLabel}
          badge={pending}
          floating={floating}
          className={className}
        />
      )}
      {compose && (
        <input
          ref={keyboard}
          aria-hidden
          tabIndex={-1}
          // Typed before the box took the focus: into the box.
          onInput={(e) => {
            const typed = e.currentTarget.value
            e.currentTarget.value = ''
            if (typed) setText((t) => t + typed)
          }}
          className="pointer-events-none fixed top-0 left-0 size-px opacity-0"
        />
      )}
      <CaptureSheet
        state={rec.phase !== 'idle' ? { stage: rec.phase } : sheet}
        elapsed={rec.elapsed}
        level={rec.level}
        text={text}
        onText={setText}
        partial={partial}
        // Read on each tick of the timer (it re-renders every 100 ms while recording).
        liveFailed={!!live.current?.failed && live.current.failed !== NO_LIVE}
        noLive={live.current?.failed === NO_LIVE}
        onClose={close}
        onSave={(to) => (rec.phase === 'idle' ? saveTyped(to) : stopTo(to))}
        onRecord={voice ? () => void record() : undefined}
        onStop={() => void stopToBox()}
        onCancel={() => {
          rec.cancel()
          endLive()?.cancel()
          setPartial('')
          // Something typed: back to the box with it. Else nothing left: closed.
          if (text.trim()) setSheet({ stage: 'compose' })
          else close()
        }}
        onRetry={() => void record()}
        primary={primary}
        intoTitle={intoTitle}
        intoToday={intoToday}
        canAsk={canAsk}
      />
    </>
  )
}
