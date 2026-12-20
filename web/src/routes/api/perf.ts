// POST /api/perf: the page's own timings (lib/perf.ts), sent in batches (fetch, keepalive). Body: a
// JSON array of entries (server/perf.server.ts). Like /api/post: small, and start.ts refuses it
// from a browser on another site.
import { createFileRoute } from '@tanstack/react-router'
import { errorResponse, readJson } from '#/server/http.server'
import { checkPerf, recordPerf } from '#/server/perf.server'

export const Route = createFileRoute('/api/perf')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          recordPerf(checkPerf(await readJson(request, 64_000)))
        } catch (e) {
          return errorResponse(e, 'perf', 400)
        }
        return new Response(null, { status: 204 })
      },
    },
  },
})
