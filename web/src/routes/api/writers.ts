// POST /api/writers: something outside Nocha says it's about to write notes, and when it's done, so
// the changes it makes are put down to it (server/note-changes.server.ts). lib/nocha_client.py's
// writer_session does it for job runs, their `after`, replies in threads and Claude in Nocha.
//   {"start": {"author": "daily-review", "via": "run", "places": ["/home/me/notes/Daily"]}} → {"id": 7}
//   {"end": 7} → {"ok": true}
// places: folders (or files) in the notes vault, absolute. Like /api/post: JSON only, from this machine
// or the tailnet; start.ts refuses writes a browser says came from another site.
import { createFileRoute } from '@tanstack/react-router'
import path from 'node:path'
import { HttpError, errorResponse, readJson } from '#/server/http.server'
import { closeSession, isVia, openSession } from '#/server/note-changes.server'
import { NOTES_DIR } from '#/server/notes.server'

export const Route = createFileRoute('/api/writers')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await readJson(request, 64 << 10, 'too large')) as Record<string, unknown>
          if (typeof body.end === 'number') return Response.json({ ok: closeSession(body.end) })
          const s = body.start as { author?: unknown; via?: unknown; places?: unknown } | undefined
          if (!s || typeof s.author !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(s.author))
            throw new HttpError('start.author: a job name or `claude`', 400)
          if (!isVia(s.via) || s.via === 'nocha') throw new HttpError('start.via: run, after, reply or agent', 400)
          if (!Array.isArray(s.places) || !s.places.length || s.places.length > 50) throw new HttpError('start.places: 1 to 50 paths', 400)
          const places = s.places.map((p) => {
            const abs = typeof p === 'string' && path.isAbsolute(p) ? path.resolve(p) : ''
            if (!abs || (abs !== NOTES_DIR && !abs.startsWith(NOTES_DIR + path.sep))) throw new HttpError(`start.places: not in the notes: ${p}`, 400)
            return abs
          })
          return Response.json({ id: openSession(s.author, s.via, places) })
        } catch (e) {
          return errorResponse(e, 'writers')
        }
      },
    },
  },
})
