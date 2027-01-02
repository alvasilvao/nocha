// Sending what was jotted down to Nocha: one capture, and what its answer means. Kept until then:
// lib/voice-queue.ts, use-capture-queue.ts. Browser only.
import { toast } from 'sonner'
import { ask } from '#/functions/agent'
import { appendDictation, saveCapture } from '#/functions/voice'
import { DM_CHANNEL, isDm } from '#/lib/dm'
import type { DmId } from '#/lib/dm'
import { errorText, isSignedOut, isUnavailable } from '#/lib/errors'
import type { LiveStream } from '#/lib/live'
import { postWav } from '#/lib/recorder'
import type { Pending } from '#/lib/voice-queue'

/** A recording shorter than this has nothing in it. */
export const MIN_BYTES = 44 + 19_200 // 0.4 s

// asked: sent to an agent (id: its DM; postId: the post there; error: its answer couldn't start). notAsked:
// a recording meant for an agent with nothing to answer it, or the agent gone, so it went in today's note.
export type Saved = {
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

/** Sends it to an agent, answering as the capture route does for a DM. */
export const askNow = async (text: string, channel: DmId, key?: string): Promise<Saved> => {
  const r = await ask({ data: { text, channel, key } })
  return { id: channel, postId: r.id, error: r.error, text, asked: true }
}

export const nothingHeard = () => toast('Didn’t catch anything', { icon: '🎤' })

const captureUrl = (p: Pending) =>
  `/api/voice/capture?to=${p.to}&at=${p.at}${p.key ? `&key=${p.key}` : ''}${p.noteId ? `&id=${encodeURIComponent(p.noteId)}` : ''}`

/**
 * A capture Nocha won't ever take, so it's dropped: a recording it refused (not a WAV, too long),
 * or words it answered with an error. Anything else (offline, restarting, 5xx, 429) may pass: it waits.
 */
export const refused = (p: Pending, e: unknown) => {
  if (isSignedOut(e)) return false
  if (!p.wav) return !isUnavailable(e)
  const status = (e as { status?: number }).status ?? 0
  return status === 400 || status === 413 || status === 415
}

/**
 * Sends one waiting capture: a recording to the capture route (transcribed there), words to
 * saveCapture, or for append to the end of their note (today's, if it's gone).
 */
export async function send(p: Pending): Promise<Saved> {
  if (p.wav) return (await postWav(captureUrl(p), p.wav)) as Saved
  const text = p.text ?? ''
  if (p.to === 'claude' || isDm(p.to)) return askNow(text, p.to === 'claude' ? DM_CHANNEL : p.to, p.key)
  if (p.to === 'append' && p.noteId) {
    try {
      return { ...(await appendDictation({ data: { id: p.noteId, text, at: p.at, key: p.key } })), text, appended: true }
    } catch (e) {
      if (isUnavailable(e) || isSignedOut(e)) throw e
    }
  }
  return { ...(await saveCapture({ data: { to: p.to === 'task' ? 'task' : 'today', text, at: p.at, key: p.key } })), text }
}

/**
 * A recording's words: the live text if the stream held up, else the recording transcribed now. Throws
 * when that can't be done. `busy`: whether it's being transcribed.
 */
export async function writeOut(wav: Blob, stream: LiveStream | null, busy: (v: boolean) => void): Promise<string> {
  if (stream && !stream.failed) {
    try {
      return (await stream.end()).trim()
    } catch (e) {
      console.warn('live dictation failed, writing out the recording instead:', errorText(e))
    }
  } else stream?.cancel()
  busy(true)
  try {
    return ((await postWav('/api/voice/transcribe', wav)) as { text: string }).text.trim()
  } finally {
    busy(false)
  }
}
