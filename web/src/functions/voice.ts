// Server functions for voice (the audio itself goes through /api/voice/*, as a raw WAV).
import { createServerFn } from '@tanstack/react-start'
import { MAX_CAPTURE } from '#/lib/share'
import { titleLinks } from '#/server/link-titles.server'
import { keyFrom, once } from '#/server/once.server'
import { ownDictation } from '#/server/setup.server'
import { removeVoiceKey, setCustomVoice, setVoiceKey, switchVoice } from '#/server/voice-key.server'
import { isProvider } from '#/server/voice-providers.server'
import { appendDictation as append, saveCaptureText, undoCapture as undo, usageThisMonth, voiceSetup } from '#/server/voice.server'

/** When it was said; anything odd (future, over a month old) means now, as the WAV route does. */
const saidAt = (raw: unknown) => {
  const at = Number(raw)
  return at && at <= Date.now() + 60_000 && at > Date.now() - 31 * 86_400_000 ? at : Date.now()
}

/**
 * A capture whose text came live (streamed while speaking): saved like /api/voice/capture saves a
 * transcribed WAV. today → { id, line }, note → { id }, task (or today with the cue word) → { id, line, task }. `at`: when it was recorded.
 */
export const saveCapture = createServerFn({ method: 'POST' })
  .validator((d: { to: 'today' | 'task'; text: string; at: number; key?: string }) => ({
    to: d.to === 'task' ? ('task' as const) : ('today' as const),
    text: String(d.text).trim().slice(0, MAX_CAPTURE),
    key: keyFrom(d.key),
    at: saidAt(d.at),
  }))
  .handler(async ({ data }) => {
    if (!data.text) throw new Error('No text to save')
    return once(data.key, async () => saveCaptureText(await titleLinks(data.text), data.to, new Date(data.at)))
  })

/** Takes a captured line back out of today's note. */
export const undoCapture = createServerFn({ method: 'POST' })
  .validator((d: { id: string; line: string }) => ({ id: String(d.id), line: String(d.line) }))
  .handler(async ({ data }) => ({ ok: undo(data.id, data.line) }))

/** Dictation that finished after its note was closed goes at the end of that note. */
export const appendDictation = createServerFn({ method: 'POST' })
  .validator((d: { id: string; text: string; at?: number; key?: string }) => ({
    id: String(d.id),
    text: String(d.text).slice(0, 100_000),
    at: saidAt(d.at),
    key: keyFrom(d.key),
  }))
  .handler(async ({ data }) => once(data.key, () => append(data.id, data.text, new Date(data.at))))

const provider = (id: unknown) => {
  if (!isProvider(id)) throw new Error('Unknown provider')
  return id
}

/** A key pasted in the page (server/voice-key.server.ts): saved, and that provider used. */
export const saveVoiceKey = createServerFn({ method: 'POST' })
  .validator((d: { provider: string; key: string }) => ({ provider: provider(d.provider), key: String(d.key ?? '').slice(0, 600) }))
  .handler(({ data }) => setVoiceKey(data.provider, data.key))

export const saveCustomVoice = createServerFn({ method: 'POST' })
  .validator((d: { url: string; model: string; key: string }) => ({
    url: String(d.url ?? '').slice(0, 600),
    model: String(d.model ?? '').slice(0, 200),
    key: String(d.key ?? '').slice(0, 600),
  }))
  .handler(({ data }) => setCustomVoice(data.url, data.model, data.key))

export const forgetVoiceKey = createServerFn({ method: 'POST' })
  .validator((id: string) => provider(id))
  .handler(({ data }) => removeVoiceKey(data))

/** Which one writes out what you say; 'device': the device's own dictation (that step of Finish setting up is done). */
export const chooseVoice = createServerFn({ method: 'POST' })
  .validator((id: string) => (id === 'device' ? ('device' as const) : provider(id)))
  .handler(({ data }) => {
    switchVoice(data)
    if (data === 'device') ownDictation()
  })

export const getVoiceUsage = createServerFn({ method: 'GET' }).handler(async () => ({ ...usageThisMonth(), ...voiceSetup() }))
