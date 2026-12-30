// Nocha's one way to jot something down, spoken or typed. One sheet (CaptureSheet): a box for the
// words, a mic that streams what you say into it, and where it goes: "Insert" (into the note, post or
// reply being edited, at its cursor: lib/voice-target.ts), "Today" (a `- HH:MM text` line in today's
// note; Insert writes the same line there), "Task" (a to-do; also when words for today start with a to-do word, "task" unless nocha.toml says), "Ask" (a
// question for the default agent in its DM, as its "Ask Nocha…" box does; its thread opens; only when something
// answers, nocha.toml's reply). With an editor on screen, Insert is the big button; without one, Add to today.
//
// Two ways in: the mic (starts recording at once) and the + (`compose`: opens the box to type; on
// the phone, floating, a tap on it records and a slide left types: AddMenu). The + key, outside a text box, is the
// side panel's + (components/QuickSwitcher.tsx lists it); so are Write and Speak in the quick switcher, and
// ⌃⌘ or Ctrl+Alt+K (lib/open-capture.ts).
// While recording, a place's button stops and saves in one tap; "Type instead" puts the words
// in the box, to fix before saving or go on typing. A place's button closes the sheet at once: the words are written out and
// saved behind it, and a toast says where they went (Open, Undo), or why they didn't.
//
// The live text is saved as it is when you stop. If the live stream fails (or saving it does), the
// recording goes the safe way instead, as a file. Recordings and typed words wait in the browser
// until Nocha has saved them (lib/voice-queue.ts), so nothing is lost without a connection; waiting
// ones are sent when Nocha is opened again. Words meant for an editor that can't be had then go at
// the end of its note once sent.
// The parts: components/capture/ (send.ts one capture to Nocha, use-capture-queue.ts those waiting,
// save.ts what's just been said or typed).
import { useLoaderData } from '@tanstack/react-router'
import { Mic, Pencil, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AddMenu } from '#/components/AddMenu'
import { CaptureSheet, joinWords } from '#/components/CaptureSheet'
import type { Primary, SaveTo, SheetState } from '#/components/CaptureSheet'
import { RowMenu } from '#/components/RowMenu'
import { MicButton } from '#/components/Voice'
import { captureSaver } from '#/components/capture/save'
import { MIN_BYTES, writeOut } from '#/components/capture/send'
import { useCaptureQueue } from '#/components/capture/use-capture-queue'
import { useAssistant } from '#/hooks/use-assistant'
import { useRecorder } from '#/hooks/use-recorder'
import { dayOfDaily } from '#/lib/daily-name'
import { ymd } from '#/lib/dates'
import { errorText, isUnavailable } from '#/lib/errors'
import { useKeptText } from '#/lib/kept-text'
import { LiveStream, NO_LIVE } from '#/lib/live'
import { savedOffline } from '#/lib/notice'
import type { CaptureWay } from '#/lib/open-capture'
import { onOpenCapture } from '#/lib/open-capture'
import { holdRecording } from '#/lib/voice-queue'
import { targetName, targetWhere, useCurrentTarget } from '#/lib/voice-target'
import type { VoiceTarget } from '#/lib/voice-target'

const NO_WORDS: string[] = []

type MicState = 'idle' | 'recording' | 'busy'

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
  const taskWords = useLoaderData({ from: '__root__', select: (d) => d.taskWords ?? NO_WORDS }) // ?? an offline copy from before this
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
  const [intoName, setIntoName] = useState({ name: '', where: '' })
  // The editor is today's daily note: "Insert" already puts the words in today, so no "Today" button.
  const [intoToday, setIntoToday] = useState(false)
  // The sheet when not recording (while recording it follows the recorder).
  const [sheet, setSheet] = useState<SheetState | null>(null)
  // The words in the box (typed, or spoken and stopped), the same in every one. Closed without saving, or the page
  // reloaded, they stay for next time.
  const [text, setText] = useKeptText('capture')
  const queue = useCaptureQueue(dailyFolder, setText)
  const { pending, sending, setSending, keep } = queue
  // The live stream while recording, and its text so far.
  const live = useRef<LiveStream | null>(null)
  const [partial, setPartial] = useState('')
  // iOS only raises the keyboard for a focus made in the tap itself: this takes it until the box is up.
  const keyboard = useRef<HTMLInputElement>(null)

  /** The editor's mark goes (the words went elsewhere, or nowhere). */
  const unmark = () => {
    into.current?.editor.current?.clearMark()
    into.current = null
  }

  const { saveText, finish } = captureSaver({ queue, into, unmark, dailyFolder, taskWords })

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
    if (primaryRef.current === 'here' && t) keep(wav, 'append', t)
    else keep(wav, primaryRef.current === 'here' ? 'today' : primaryRef.current)
  }
  const rec = useRecorder({ onStop: stoppedAlone, onUnmount: stoppedAlone })

  /** The sheet opens for a new capture: the editor on screen (if any) is marked, for Insert. */
  const begin = () => {
    into.current = here
    setIntoName(here ? { name: targetName(here), where: targetWhere(here) } : { name: '', where: '' })
    setIntoToday(!!here && dayOfDaily(here.id, dailyFolder) === ymd(new Date()))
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
      // No microphone (blocked, or none): the + still takes it typed.
      if (compose) {
        toast.error(errorText(e), { icon: '🎤' })
        return setSheet({ stage: 'compose' })
      }
      unmark()
      setSheet({ stage: 'error', message: errorText(e) })
    }
  }

  // Asked for from elsewhere (lib/open-capture.ts): the side panel's + again. With its own sheet open, Speak is
  // the sheet's mic, or stops and saves; with another dialog open, it's left alone.
  const asked = useRef<(way: CaptureWay) => void>(() => {})
  asked.current = (way) => {
    const mine = rec.phase !== 'idle' || !!sheet
    if (!mine && document.querySelector('[role=dialog]')) return
    if (way === 'write') return mine ? undefined : write()
    if (voice && sheet?.stage !== 'writing') void record()
  }
  useEffect(() => (compose && !floating ? onOpenCapture((way) => asked.current(way)) : undefined), [compose, floating])

  /** A place's button while recording: stop, and save it all there. */
  const stopTo = (to: SaveTo) => {
    const typed = text.trim()
    setText('')
    const wav = rec.stop()
    const stream = endLive()
    setSheet(null)
    if (wav) return void finish(wav, to, stream, typed)
    stream?.cancel()
    const t = into.current
    into.current = null
    if (typed) {
      if (to !== 'here') t?.editor.current?.clearMark()
      saveText(typed, to, t)
    } else t?.editor.current?.clearMark()
  }

  /** "Type instead": recording stops and the words go in the box, to fix or go on typing. */
  const stopToBox = async () => {
    const wav = rec.stop()
    const stream = endLive()
    if (!wav || wav.size < MIN_BYTES) {
      stream?.cancel()
      setPartial('')
      return setSheet({ stage: 'compose' })
    }
    setSheet({ stage: 'writing' })
    const goesTo = into.current
    const inNote = primaryRef.current === 'here' && goesTo ? { to: 'append' as const, noteId: goesTo.id, title: goesTo.title } : { to: 'today' as const }
    const held = holdRecording({ wav, at: Date.now(), ...inNote })
    try {
      const words = await writeOut(wav, stream, setSending)
      if (words) setText((t) => joinWords(t, words))
      // In the box, which is kept too.
      void held.drop()
    } catch (e) {
      // Not lost: the recording waits here and goes where the big button says once sent.
      const t = into.current
      if (primaryRef.current === 'here' && t) void keep(wav, 'append', t, held)
      else void keep(wav, 'today', null, held)
      const goes = t && primaryRef.current === 'here' ? `at the end of “${t.title}”` : 'to today'
      if (isUnavailable(e)) savedOffline(`The recording is kept and goes ${goes}`)
      else toast.error(`Couldn’t write it out: ${errorText(e)}. The recording is kept and goes ${goes} once sent.`)
    }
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
    unmark()
    setSheet(null)
  }

  const say = voice ? 'Write or speak' : 'Write'
  const hereName = here && (here.note ? `this note (${targetWhere(here)})` : here.title)
  const label = compose
    ? here
      ? `${say}: in ${hereName}, to today, a task${canAsk ? `, or ask ${assistant}` : ''}`
      : `${say}: to today, a task${canAsk ? `, or ask ${assistant}` : ''}`
    : here
      ? `Voice: in ${hereName}, or to today`
      : 'Voice note to today, or a task'
  const state: MicState = rec.phase === 'recording' ? 'recording' : rec.phase === 'starting' ? 'busy' : 'idle'
  const fullLabel = `${label}${pending ? ` (${pending} waiting to send)` : sending ? ' (sending…)' : ''}`
  if (!voice && !compose) return null
  return (
    <>
      {compose && floating && voice ? (
        <AddMenu state={state} record={() => void record()} write={write} label={fullLabel} badge={pending} />
      ) : compose ? (
        // The +: a right-click offers both ways in.
        <RowMenu<HTMLButtonElement>
          model={{
            title: say,
            actions: [
              { label: 'Write', icon: <Pencil />, onSelect: write },
              ...(voice ? [{ label: 'Speak', icon: <Mic />, onSelect: () => void record() }] : []),
            ],
            remind: null,
          }}
        >
          {(ref) => (
            <MicButton
              ref={ref}
              state={state}
              icon={<Plus />}
              onClick={() => (state === 'idle' ? write() : void record())}
              label={fullLabel}
              perf={state === 'idle' ? '+ write' : undefined}
              badge={pending}
              floating={floating}
              className={className}
            />
          )}
        </RowMenu>
      ) : (
        <MicButton
          state={state}
          onClick={() => void record()}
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
        primary={primary}
        intoName={intoName.name}
        intoWhere={intoName.where}
        intoToday={intoToday}
        canAsk={canAsk}
      />
    </>
  )
}
