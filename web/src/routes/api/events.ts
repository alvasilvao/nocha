// GET /api/events: server-sent events. Sends {"channel": id} whenever a channel changes,
// so open pages refresh by themselves. First, the server's build (`event: build`): a page from an
// older build reloads (src/routes/__root.tsx).
import { createFileRoute } from '@tanstack/react-router'
import { BUILD } from '#/lib/build'
import { bus } from '#/server/bus.server'

export const Route = createFileRoute('/api/events')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const enc = new TextEncoder()
        let cleanup = () => {}
        const stream = new ReadableStream({
          start(controller) {
            const send = (s: string) => {
              try {
                controller.enqueue(enc.encode(s))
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
            send(`retry: 3000\nevent: build\ndata: ${BUILD}\n\n`)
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
