// POST /api/post: how bots post (bin/post wraps it). Body: JSON PostInput (format in web/README.md).
// Requiring a JSON content type means a web page elsewhere can't post here with a plain form; start.ts
// also refuses writes a browser says came from another site.
import { createFileRoute } from '@tanstack/react-router'
import { postMessage } from '#/server/messages.server'
import { errorResponse, readJson } from '#/server/http.server'

/** Posts are markdown text (the largest so far ~4 KB); anything near this is a mistake. */
const MAX_POST_BYTES = 1 << 20

export const Route = createFileRoute('/api/post')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // 400: not JSON, or the post doesn't fit the format (the poster must fix it). 500: Nocha
        // failed (busy database, disk), so bin/post queues it in the outbox to try again.
        try {
          const msg = await readJson(request, MAX_POST_BYTES, 'post too large (max 1 MiB)')
          return Response.json({ id: postMessage(msg) })
        } catch (e) {
          return errorResponse(e, 'post')
        }
      },
    },
  },
})
