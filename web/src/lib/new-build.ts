// A deploy while Nocha is open: the new build's files, fetched by the service worker (public/sw.js) while this page
// goes on, so the reload that follows (routes/__root.tsx) has them here already. Browser only.

/** The reload doesn't wait longer than this: a slow connection, or a worker from before it could do this. */
export const FETCH_MS = 15_000

/** Resolves once the new build's files are here, or it's no use waiting. */
export async function fetchNewBuild() {
  const worker = typeof navigator === 'undefined' ? null : navigator.serviceWorker?.controller
  if (!worker) return
  const { port1, port2 } = new MessageChannel()
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, FETCH_MS)
    port1.onmessage = () => {
      clearTimeout(timer)
      resolve()
    }
    worker.postMessage({ type: 'new-build' }, [port2])
  })
  port1.close()
}
