// POST /api/thread-status: bin/bot-reply says how an answer is going (queued, running, a step,
// done, failed), so the thread shows it live. Body: JSON {replyId, state, text?, unit?}
// (server/answers.server.ts). Like /api/post: exactly application/json, small, and start.ts
// refuses it from a browser on another site.
import { createFileRoute } from '@tanstack/react-router'
import { errorResponse, readJson } from '#/server/http.server'
import { applyStatus, checkStatus } from '#/server/answers.server'

export const Route = createFileRoute('/api/thread-status')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let update
        try {
          update = checkStatus(await readJson(request, 4096))
        } catch (e) {
          return errorResponse(e, 'thread-status', 400)
        }
        return applyStatus(update) ? Response.json({ ok: true }) : Response.json({ error: 'no such reply' }, { status: 404 })
      },
    },
  },
})
