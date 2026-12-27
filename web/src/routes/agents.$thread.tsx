import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { Empty } from '#/components/PaneHeader'
import { ThreadView } from '#/components/Thread'
import { NewThread } from '#/components/threads/NewThread'
import { getThread } from '#/functions/threads'
import { useSwipeToClose } from '#/hooks/use-swipe-to-close'
import { channelLink, NEW_THREAD } from '#/lib/channel-link'
import { postId } from '#/lib/channel-route'
import { DM_CHANNEL } from '#/lib/dm'
import { closeOverlay, openOverlay } from '#/lib/overlay'
import { leavingBy } from '#/lib/page-transition'

// Ask Nocha, beside the agents (the whole screen on a phone): /agents/new, a new thread with it, then /agents/<post id>,
// that thread. It's one of its DM's, opened here. A route of its own, inside the page's: a live update loads it again,
// and not the agents, which are slow to read (lib/live-refresh.ts).
export const Route = createFileRoute('/agents/$thread')({
  loader: async ({ params }) => {
    const id = postId(params.thread)
    return { thread: id ? await getThread({ data: id }) : null }
  },
  component: AgentsThread,
})

const agentsPage = getRouteApi('/agents')

function AgentsThread() {
  const router = useRouter()
  const { thread } = Route.useLoaderData()
  const isNew = Route.useParams().thread === NEW_THREAD
  const { page } = agentsPage.useLoaderData()
  const nocha = 'error' in page ? undefined : page.agents.find((a) => a.default)
  const close = (by: 'arrow' | 'swipe' = 'arrow') => {
    leavingBy(by)
    closeOverlay(router, '/agents')
  }
  const back = { label: 'Agents', go: () => close(), phoneOnly: true }
  const box = useRef<HTMLDivElement>(null)
  useSwipeToClose(box, () => close('swipe'), { under: () => document.getElementById('agents-list'), key: isNew ? NEW_THREAD : thread?.post.id })

  // An answer came: what it made or changed shows in the list.
  const answers = thread && !thread.answering ? thread.replies.length : null
  const had = useRef(answers)
  useEffect(() => {
    if (answers === null || answers === had.current) return
    had.current = answers
    void router.invalidate({ filter: (m) => m.routeId === '/agents' })
  }, [answers, router])

  return (
    <div ref={box} data-swipe-close className="lg:col-start-2 lg:row-start-2 lg:h-full lg:overflow-y-auto lg:border-l">
      {isNew ? (
        <NewThread
          channel={DM_CHANNEL}
          who={{ label: nocha?.label ?? 'Nocha', icon: nocha?.icon ?? '' }}
          onClose={() => close()}
          onAsked={(id) => openOverlay(router, `/agents/${id}`, { open: true })}
          back={back}
        />
      ) : thread ? (
        <ThreadView
          key={thread.post.id}
          data={thread}
          onClose={() => close()}
          onChannel={() => void router.navigate({ ...channelLink(thread.channel.name), search: { at: thread.post.id }, hash: `m${thread.post.id}` })}
          back={back}
        />
      ) : (
        <Empty>
          That thread is gone.{' '}
          <button type="button" className="text-primary hover:underline" onClick={() => close()}>
            Back
          </button>
        </Empty>
      )}
    </div>
  )
}
