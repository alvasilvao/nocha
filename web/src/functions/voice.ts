// Server functions for voice (the audio itself goes through /api/voice/*, as a raw WAV).
import { createServerFn } from '@tanstack/react-start'
import { appendDictation as append, saveCaptureText, undoCapture as undo, usageThisMonth } from '#/server/voice.server'

/**
 * A capture whose text came live (streamed while speaking): saved like /api/voice/capture saves a
 * transcribed WAV. today → { id, line }, note → { id }, task (or today with the cue word) → { id, line, task }. `at`: when it was recorded.
 */
export const saveCapture = createServerFn({ method: 'POST' })
  .validator((d: { to: 'today' | 'task'; text: string; at: number }) => {
    const at = Number(d.at)
    return {
      to: d.to === 'task' ? ('task' as const) : ('today' as const),
      text: String(d.text).trim().slice(0, 100_000),
      // Anything odd (future, over a month old) means now, as the WAV route does.
      at: at && at <= Date.now() + 60_000 && at > Date.now() - 31 * 86_400_000 ? at : Date.now(),
    }
  })
  .handler(async ({ data }) => {
    if (!data.text) throw new Error('No text to save')
    return saveCaptureText(data.text, data.to, new Date(data.at))
  })

/** Takes a captured line back out of today's note. */
export const undoCapture = createServerFn({ method: 'POST' })
  .validator((d: { id: string; line: string }) => ({ id: String(d.id), line: String(d.line) }))
  .handler(async ({ data }) => ({ ok: undo(data.id, data.line) }))

/** Dictation that finished after its note was closed goes at the end of that note. */
export const appendDictation = createServerFn({ method: 'POST' })
  .validator((d: { id: string; text: string }) => ({ id: String(d.id), text: String(d.text).slice(0, 100_000) }))
  .handler(async ({ data }) => append(data.id, data.text))

import { ownDictation, usesOwnDictation } from '#/server/setup.server'
import { setVoiceKey } from '#/server/voice-key.server'

/** Nocha's own voice: its key, pasted in the page (server/voice-key.server.ts). */
export const saveVoiceKey = createServerFn({ method: 'POST' })
  .validator((key: string) => String(key ?? '').slice(0, 600))
  .handler(({ data }) => setVoiceKey(data))

/** Dictating with the device's own: that step of Finish setting up is done. */
export const chooseOwnDictation = createServerFn({ method: 'POST' }).handler(() => {
  ownDictation()
  return { ok: true }
})

export const getVoiceUsage = createServerFn({ method: 'GET' }).handler(async () => ({ ...(await usageThisMonth()), own: usesOwnDictation() }))
