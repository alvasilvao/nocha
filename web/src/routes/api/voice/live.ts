// Live dictation (see server/voice-live.server.ts). All POSTs need the X-Nocha-Voice header.
//   POST ?op=start&mode=note          → { id }       opens the stream to Muse
//   POST ?op=audio&id=…   (raw PCM)   → 204          24 kHz, 16-bit little-endian, mono
//   POST ?op=end&id=…                 → { text }     the final text (~0.2 s after the last audio)
//   POST ?op=cancel&id=…              → 204
//   GET  ?id=…                        → text/event-stream of {type: 'partial', text} / error / closed
import { createFileRoute } from '@tanstack/react-router'
import { liveSession, startLive } from '#/server/voice-live.server'
import type { LiveEvent } from '#/server/voice-live.server'
import { VoiceError } from '#/server/voice.server'
import { checkCaller } from '#/server/voice-http.server'
import { errorResponse, readBody } from '#/server/http.server'

const MAX_CHUNK = 5 * 48_000 // 5 s of audio in one request is plenty

export const Route = createFileRoute('/api/voice/live')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          checkCaller(request)
          const q = new URL(request.url).searchParams
          const op = q.get('op')
          if (op === 'start') return Response.json({ id: startLive(q.get('mode') === 'capture' ? 'capture' : 'note') })
          const s = liveSession(q.get('id') ?? '', op === 'end')
          if (op === 'audio') {
            const buf = new Uint8Array(await readBody(request, MAX_CHUNK, 'bad audio chunk'))
            if (buf.length % 2) throw new VoiceError('bad audio chunk', 400)
            s.audio(buf)
            return new Response(null, { status: 204 })
          }
          if (op === 'end') return Response.json({ text: await s.end() })
          if (op === 'cancel') {
            s.cancel()
            return new Response(null, { status: 204 })
          }
          throw new VoiceError('unknown op', 400)
        } catch (e) {
          return errorResponse(e, 'voice')
        }
      },

      GET: ({ request }) => {
        let s
        try {
          s = liveSession(new URL(request.url).searchParams.get('id') ?? '')
        } catch (e) {
          return errorResponse(e, 'voice')
        }
        const session = s
        const enc = new TextEncoder()
        let cleanup = () => {}
        const stream = new ReadableStream({
          start(controller) {
            const close = () => {
              cleanup()
              try {
                controller.close()
              } catch {}
            }
            const onEvent = (e: LiveEvent) => {
              try {
                controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`))
              } catch {
                cleanup()
              }
              if (e.type === 'closed') close()
            }
            session.events.on('event', onEvent)
            cleanup = () => session.events.off('event', onEvent)
            request.signal.addEventListener('abort', close)
            controller.enqueue(enc.encode('retry: 1000\n\n'))
          },
          cancel() {
            cleanup()
          },
        })
        return new Response(stream, {
          headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' },
        })
      },
    },
  },
})
