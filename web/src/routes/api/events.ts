// GET /api/events: server-sent events. Sends {"channel": id} whenever a channel changes,
// so open pages refresh by themselves. First, the server's build (`event: build`): a page from an
// older build reloads (src/routes/__root.tsx). It ends when the device's sign-in does (signed out,
// removed): start.ts checks that only as it opens.
import { SPACE } from '#/lib/space'
import { createFileRoute } from '@tanstack/react-router'
import { BUILD } from '#/lib/build'
import { sessionGood } from '#/server/auth.server'
import { bus } from '#/server/bus.server'
import { isThisComputer } from '#/server/request-checks.server'

export const Route = createFileRoute('/api/events')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const enc = new TextEncoder()
        let cleanup = () => {}
        const letIn = () => isThisComputer(request) || sessionGood(request.headers.get('cookie'))
        const stream = new ReadableStream({
          start(controller) {
            const send = (s: string) => {
              try {
                if (letIn()) return controller.enqueue(enc.encode(s))
                cleanup()
                controller.close() // the page asks again, and gets the 401
              } catch {
                cleanup()
              }
            }
            const onChange = (e: { channel: string }) => send(`data: ${JSON.stringify(e)}\n\n`)
            const ping = setInterval(() => send(': ping\n\n'), 25_000).unref()
            bus.on('change', onChange)
            cleanup = () => {
              clearInterval(ping)
              bus.off('change', onChange)
            }
            request.signal.addEventListener('abort', () => {
              cleanup()
              try {
                controller.close()
              } catch {}
            })
            send(`retry: 3000\nevent: space\ndata: ${SPACE}\n\nevent: build\ndata: ${BUILD}\n\n`)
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
