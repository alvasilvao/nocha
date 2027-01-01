// Who writes out what you say (Settings → Voice): Meta's Muse, OpenAI, Groq, ElevenLabs, Mistral,
// Deepgram, a server of your own that speaks OpenAI's transcription API, or nobody (your device's dictation). The keys are in
// Nocha's keys file, the choice in nocha.toml's [voice] (server/voice-key.server.ts). Server only.
import { voiceSettings } from '#/server/paths.server'

export type ProviderId = 'muse' | 'openai' | 'groq' | 'elevenlabs' | 'mistral' | 'deepgram' | 'custom'
export type Choice = ProviderId | 'device'

export type Provider = {
  name: string
  keyVar: string
  /** USD an hour of audio, for the usage line; muse's is nocha.toml's. */
  price?: number
  /** The most one recording may weigh. */
  maxBytes: number
  url?: string
  model?: string
}

const MB = 1024 * 1024
export const PROVIDERS: Record<ProviderId, Provider> = {
  muse: { name: 'Meta', keyVar: 'MODEL_API_KEY', maxBytes: 32 * MB },
  openai: { name: 'OpenAI', keyVar: 'OPENAI_VOICE_KEY', price: 0.27, maxBytes: 25 * MB, url: 'https://api.openai.com/v1/audio/transcriptions', model: 'gpt-transcribe' },
  groq: { name: 'Groq', keyVar: 'GROQ_VOICE_KEY', price: 0.04, maxBytes: 25 * MB, url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3-turbo' },
  elevenlabs: { name: 'ElevenLabs', keyVar: 'ELEVENLABS_VOICE_KEY', price: 0.2, maxBytes: 32 * MB, url: 'https://api.elevenlabs.io/v1/speech-to-text', model: 'scribe_v2' },
  mistral: { name: 'Mistral', keyVar: 'MISTRAL_VOICE_KEY', price: 0.21, maxBytes: 25 * MB, url: 'https://api.mistral.ai/v1/audio/transcriptions', model: 'voxtral-mini-latest' },
  // Its price with one language; more than one is its multilingual rate, a little higher.
  deepgram: { name: 'Deepgram', keyVar: 'DEEPGRAM_VOICE_KEY', price: 0.26, maxBytes: 32 * MB, url: 'https://api.deepgram.com/v1/listen', model: 'nova-3' },
  custom: { name: 'your server', keyVar: 'CUSTOM_VOICE_KEY', price: 0, maxBytes: 25 * MB },
}
export const isProvider = (id: unknown): id is ProviderId => typeof id === 'string' && Object.hasOwn(PROVIDERS, id)

export const keyOf = (id: ProviderId) => process.env[PROVIDERS[id].keyVar] || ''
/** Where the custom server is: its base address, and the model it wants. */
export const customServer = () => ({ url: process.env.CUSTOM_VOICE_URL || '', model: process.env.CUSTOM_VOICE_MODEL || '' })
/** Set up enough to be used (a server of your own may want no key). */
export const isSetUp = (id: ProviderId) => (id === 'custom' ? !!(customServer().url && customServer().model) : !!keyOf(id))

/** What's chosen. None named (a key pasted before there was a choice): Muse, if it has its key. */
export function chosen(): Choice {
  const v = voiceSettings().provider
  if (v === 'device' || isProvider(v)) return v
  return keyOf('muse') ? 'muse' : 'device'
}

/** The provider Nocha's mic uses; null: no mic. */
export function voiceProvider(): ProviderId | null {
  const c = chosen()
  return c !== 'device' && isSetUp(c) ? c : null
}
