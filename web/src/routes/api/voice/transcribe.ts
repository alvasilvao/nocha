// POST /api/voice/transcribe: a WAV (audio/wav) → { text }. Dictation into a note: one line per pause.
import { createFileRoute } from '@tanstack/react-router'
import { transcribe } from '#/server/voice.server'
import { readWav } from '#/server/voice-http.server'
import { errorResponse } from '#/server/http.server'

export const Route = createFileRoute('/api/voice/transcribe')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return Response.json({ text: await transcribe(await readWav(request), 'note') })
        } catch (e) {
          return errorResponse(e, 'voice')
        }
      },
    },
  },
})
