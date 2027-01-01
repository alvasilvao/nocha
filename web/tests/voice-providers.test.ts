// What each voice provider is sent (server/voice.server.ts), with the network stubbed.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setVoiceProvider } from '#/server/paths.server'
import { languageCodes, transcribe } from '#/server/voice.server'

/** A second of silence as the app records it: mono, 16-bit, 24 kHz. */
function wav() {
  const b = Buffer.alloc(44 + 48_000)
  b.write('RIFF', 0)
  b.write('WAVE', 8)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(24_000, 24)
  b.writeUInt16LE(16, 34)
  return b
}

async function sent({ provider, ...env }: Record<string, string>, reply: object = { text: ' hello ' }) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
  setVoiceProvider(provider)
  const fetch = vi.fn().mockResolvedValue(Response.json(reply))
  vi.stubGlobal('fetch', fetch)
  expect(await transcribe(wav(), 'note')).toBe('hello')
  const [url, init] = fetch.mock.calls[0] as [string, { headers: Record<string, string>; body: FormData }]
  return { url, auth: init.headers.Authorization, headers: init.headers, form: init.body }
}

describe('voice providers', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('OpenAI', async () => {
    const r = await sent({ provider: 'openai', OPENAI_VOICE_KEY: 'o' })
    expect(r.url).toBe('https://api.openai.com/v1/audio/transcriptions')
    expect(r.auth).toBe('Bearer o')
    expect(r.form.get('model')).toBe('gpt-transcribe')
    expect(r.form.getAll('languages[]')).toEqual(['en'])
    expect(r.form.get('file')).toBeInstanceOf(Blob)
  })

  it('Groq', async () => {
    const r = await sent({ provider: 'groq', GROQ_VOICE_KEY: 'g' })
    expect(r.url).toBe('https://api.groq.com/openai/v1/audio/transcriptions')
    expect(r.form.get('model')).toBe('whisper-large-v3-turbo')
    expect(r.form.get('language')).toBe('en')
  })

  it('ElevenLabs', async () => {
    const r = await sent({ provider: 'elevenlabs', ELEVENLABS_VOICE_KEY: 'e' })
    expect(r.url).toBe('https://api.elevenlabs.io/v1/speech-to-text')
    expect(r.headers['xi-api-key']).toBe('e')
    expect(r.form.get('model_id')).toBe('scribe_v2')
    expect(r.form.get('language_code')).toBe('en')
  })

  it('Mistral', async () => {
    const r = await sent({ provider: 'mistral', MISTRAL_VOICE_KEY: 'm' })
    expect(r.url).toBe('https://api.mistral.ai/v1/audio/transcriptions')
    expect(r.auth).toBe('Bearer m')
    expect(r.form.get('model')).toBe('voxtral-mini-latest')
  })

  it('Deepgram takes the file as the body, and answers in its own shape', async () => {
    const r = await sent({ provider: 'deepgram', DEEPGRAM_VOICE_KEY: 'd' }, { results: { channels: [{ alternatives: [{ transcript: 'hello' }] }] } })
    expect(r.url).toBe('https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&language=en')
    expect(r.auth).toBe('Token d')
    expect(r.form).toBeInstanceOf(Blob)
  })

  it('a server of your own, with no key', async () => {
    const r = await sent({ provider: 'custom', CUSTOM_VOICE_URL: 'http://box:8000/v1', CUSTOM_VOICE_MODEL: 'w', CUSTOM_VOICE_KEY: '' })
    expect(r.url).toBe('http://box:8000/v1/audio/transcriptions')
    expect(r.auth).toBeUndefined()
    expect(r.form.get('model')).toBe('w')
  })

  it('language names become codes, or none if one isn’t known', () => {
    expect(languageCodes(['English', 'spanish'])).toEqual(['en', 'es'])
    expect(languageCodes(['English', 'Klingon'])).toEqual([])
  })
})
