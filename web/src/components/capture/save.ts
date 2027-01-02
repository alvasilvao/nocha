// Saving a capture where it was sent: typed words, or a recording just stopped. Nothing is let go of
// before Nocha has it or it waits on this device.
import { toast } from 'sonner'
import { joinWords } from '#/components/CaptureSheet'
import type { SaveTo } from '#/components/CaptureSheet'
import { MIN_BYTES, askNow, nothingHeard, send, writeOut } from '#/components/capture/send'
import type { CaptureQueue } from '#/components/capture/use-capture-queue'
import { appendDictation, saveCapture } from '#/functions/voice'
import { changeKey } from '#/lib/change-key'
import { dayOfDaily } from '#/lib/daily-name'
import { logLine, ymd } from '#/lib/dates'
import { isDm } from '#/lib/dm'
import { errorText, isUnavailable } from '#/lib/errors'
import type { LiveStream } from '#/lib/live'
import { savedOffline } from '#/lib/notice'
import { afterTaskCue, taskCuePattern } from '#/lib/task-cue'
import { addPending, holdRecording } from '#/lib/voice-queue'
import type { Pending } from '#/lib/voice-queue'
import type { VoiceTarget } from '#/lib/voice-target'

/** `into`: the editor this capture may go into; `unmark` lets it go. `dailyFolder`: where the days' notes are.
 * `taskWords`: those that make it a to-do. */
export function captureSaver({
  queue: { putBack, saved, flush, keep, setSending },
  into,
  unmark,
  dailyFolder,
  taskWords,
}: {
  queue: CaptureQueue
  into: React.RefObject<VoiceTarget | null>
  unmark: () => void
  dailyFolder: string
  taskWords: string[]
}) {
  /** Its line in the day's note: with its time, or a to-do when it starts with a to-do word. */
  const dayLine = (words: string, said: Date) => {
    const todo = afterTaskCue(words, taskCuePattern(taskWords))
    return todo ? `- [ ] ${todo.replace(/\s*\n\s*/g, ' ')}` : logLine(words, said)
  }

  /** The words, into the editor at its mark; its note's end if the editor is gone by now. In today's note
   * they're written as Today writes them (`at`: when they were said; the server does it when the editor is gone).
   * False when they're in neither a note nor the queue. */
  const place = async (t: VoiceTarget, words: string, at = Date.now(), key = changeKey()): Promise<boolean> => {
    const editor = t.editor.current
    const said = new Date(at)
    if (editor) {
      editor.insertAtMark(dayOfDaily(t.id, dailyFolder) === ymd(said) ? dayLine(words, said) : words)
      return true
    }
    try {
      const r = await appendDictation({ data: { id: t.id, text: words, at, key } })
      saved({ text: words, to: 'append', noteId: t.id, title: t.title, at }, { ...r, text: words, appended: true })
      return true
    } catch (e) {
      // Kept here. Offline, they're sent to the end of the note once Nocha is back; else now, to today's if the note is gone (send.ts).
      const kept = await addPending({ text: words, key, to: 'append', noteId: t.id, title: t.title, at }).then(
        () => true,
        () => false,
      )
      if (kept) {
        if (isUnavailable(e)) savedOffline(`The words for “${t.title}” are kept`)
        else flush()
        return true
      }
      const copied = (await navigator.clipboard?.writeText(words).then(() => true, () => false)) ?? false
      toast.error(`Couldn’t save the words: ${errorText(e)}. ${copied ? 'They’re on the clipboard.' : `They were: ${words}`}`, copied ? undefined : { duration: Infinity })
      return false
    }
  }

  /** Words (typed, or written out already) to where they go: kept on the device until Nocha has them. */
  const saveText = async (words: string, to: SaveTo, t: VoiceTarget | null) => {
    if (to === 'here' && t) return void (await place(t, words))
    const p: Pending = { text: words, to: to === 'here' ? 'today' : to, at: Date.now(), key: changeKey() }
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
      return void nothingHeard()
    }
    // Kept before anything else: writing it out can take a while, and the app may be closed meanwhile.
    const at = Date.now()
    const held = holdRecording({ wav, to: 'append', noteId: t.id, title: t.title, at, typed })
    let words: string
    try {
      words = await writeOut(wav, stream, setSending)
    } catch (e) {
      console.warn('transcribing failed, keeping the recording:', errorText(e))
      if (typed) await place(t, typed, at)
      else t.editor.current?.clearMark()
      return keep(wav, 'append', t, held)
    }
    const all = joinWords(typed, words)
    if (!all) {
      void held.drop()
      t.editor.current?.clearMark()
      return void nothingHeard()
    }
    // The recording goes only once its words are safe.
    if (await place(t, all, at, held.key)) await held.drop()
    else await held.release()
  }

  /** Recording stopped by a place's button: typed words and the live text if the stream held up, else the file. */
  const finish = async (wav: Blob, to: SaveTo, stream: LiveStream | null, typed: string): Promise<void> => {
    if (to === 'here') return void (await finishHere(wav, stream, typed))
    unmark()
    // The words typed go on their own when the recording can't join them.
    const alone = () => typed && void saveText(typed, to, null)
    if (wav.size < MIN_BYTES && typed) {
      stream?.cancel()
      return void alone()
    }
    if (wav.size < MIN_BYTES || !stream || stream.failed) {
      stream?.cancel()
      alone()
      return void (await keep(wav, to))
    }
    const at = Date.now()
    // Kept before anything else: writing it out can take a while, and the app may be closed meanwhile.
    const held = holdRecording({ wav, to, at, typed })
    let words: string
    try {
      words = (await stream.end()).trim()
    } catch (e) {
      console.warn('live capture failed, sending the recording instead:', errorText(e))
      alone()
      return void (await keep(wav, to, null, held))
    }
    const all = joinWords(typed, words)
    if (!all) {
      void held.drop()
      return void nothingHeard()
    }
    try {
      const r = isDm(to) ? await askNow(all, to, held.key) : { ...(await saveCapture({ data: { to, text: all, at, key: held.key } })), text: all }
      await held.drop()
      saved({ wav, to, at }, r)
    } catch (e) {
      console.warn('saving the live capture failed, sending the recording instead:', errorText(e))
      alone()
      void keep(wav, to, null, held)
    }
  }

  return { saveText, finish }
}
