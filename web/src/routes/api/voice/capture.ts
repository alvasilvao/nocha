// POST /api/voice/capture?to=today|task|dm-<agent>&at=<ms>&key=<its own>: a WAV (audio/wav) → transcribed and saved in one go, so a
// recording queued on the phone is done once Nocha answers.
// today: `- HH:MM text` in the note of the day it was recorded (`at`: sent later if it waited offline)
// → { id, line, text } (to=note, from captures queued before the Note button went, is today too). task, or today starting with a to-do word (nocha.toml's [voice]):
// `- [ ] text` at the end of the day's note → { id, line, text, task: true }.
// append&id=<note id>: words meant for a note's cursor that couldn't go in then: added to the end of
// that note (in the day's own, saved as today does, with its line) → { id, text, appended: true } (or, the note gone, in today's note like today → { id, line, text }).
// dm-<agent>: the words sent in that agent's DM (server/agent.server.ts; claude, from captures queued before, is the default agent's) → { id: its channel, postId, error, text, asked: true };
// with nothing to answer (nocha.toml's reply empty, or the agent deleted since) they go in today's note instead, so they aren't lost → { …today, notAsked: true }.
import { createFileRoute } from '@tanstack/react-router'
import { appendDictation, saveCaptureText, transcribe } from '#/server/voice.server'
import { readWav } from '#/server/voice-http.server'
import { keyFrom, once } from '#/server/once.server'
import { errorResponse } from '#/server/http.server'
import { askClaude, hasDm } from '#/server/agent.server'
import { DM_CHANNEL, isDm } from '#/lib/dm'
import { replyCommand } from '#/server/paths.server'

export const Route = createFileRoute('/api/voice/capture')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const q = new URL(request.url).searchParams
          const raw = q.get('to')
          const dm = raw === 'claude' ? DM_CHANNEL : raw && isDm(raw) ? raw : null
          const to = raw === 'task' || raw === 'append' ? raw : 'today'
          const id = q.get('id') ?? ''
          if (to === 'append' && !id) return Response.json({ error: 'append needs id' }, { status: 400 })
          // When it was recorded; anything odd (future, over a month old) means now.
          const at = Number(q.get('at'))
          const when = at && at <= Date.now() + 60_000 && at > Date.now() - 31 * 86_400_000 ? new Date(at) : new Date()
          // Sent again because its answer never came: not a second time.
          const saved = await once(keyFrom(q.get('key')), async () => {
            const text = await transcribe(await readWav(request), to === 'append' ? 'note' : 'capture')
            if (!text) return { empty: true, text: '' }
            if (dm) {
              if (!replyCommand() || !hasDm(dm)) return { ...saveCaptureText(text, 'today', when), text, notAsked: true }
              const r = await askClaude(text, dm)
              return { id: dm, postId: r.id, error: r.error, text, asked: true }
            }
            if (to === 'append') {
              // The note was deleted meanwhile: the words go in today's note.
              try {
                return { ...appendDictation(id, text, when), text, appended: true }
              } catch (e) {
                if ((e as { status?: number }).status !== 404) throw e
                return { ...saveCaptureText(text, 'today', when), text }
              }
            }
            return { ...saveCaptureText(text, to, when), text }
          })
          return Response.json(saved)
        } catch (e) {
          return errorResponse(e, 'voice')
        }
      },
    },
  },
})
