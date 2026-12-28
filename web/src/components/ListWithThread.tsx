import { useRouter } from '@tanstack/react-router'
import { useLayoutEffect, useRef } from 'react'
import { Empty } from '#/components/PaneHeader'
import { PaneTopLine } from '#/components/PaneTop'
import { ThreadView } from '#/components/Thread'
import type { ThreadPage } from '#/functions/threads'
import { useSwipeToClose } from '#/hooks/use-swipe-to-close'
import { channelLink } from '#/lib/channel-link'
import { closeOverlay } from '#/lib/overlay'
import { leavingBy } from '#/lib/page-transition'
import { reset } from '#/lib/swipe'
import { cn } from '#/lib/utils'

/**
 * A page's list with a post's thread open over it, both in its address (Threads & DMs, Catch up's
 * Earlier): the whole screen on a phone; when wide, a column on the right, its header level with the
 * page's (components/PaneTop.tsx). `thread`: null when the post is gone. `name`: the page's, which the
 * thread's ‹ says. `listHref`: the list's own address, for a thread that came with the address.
 */
export function ListWithThread({ open, thread, name, listHref, children }: { open: boolean; thread: ThreadPage | null; name: string; listHref: string; children: React.ReactNode }) {
  const router = useRouter()
  // Back to the list as it was (lib/overlay.ts). by: the ‹ arrow, or a swipe, which has moved the page.
  const close = (by: 'arrow' | 'swipe' = 'arrow') => {
    leavingBy(by)
    closeOverlay(router, listHref)
  }
  const threadBox = useRef<HTMLDivElement>(null)
  const listBox = useRef<HTMLDivElement>(null)
  useSwipeToClose(threadBox, () => close('swipe'), { under: () => listBox.current, key: thread?.post.id })
  useLayoutEffect(() => reset(listBox.current), [open])
  return (
    <div
      className={cn(
        open &&
          'relative lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)] lg:grid-rows-[minmax(0,1fr)]',
      )}
    >
      <div ref={listBox} className={cn(open && 'max-lg:hidden split-scroll lg:h-full lg:overflow-y-auto')}>
        {children}
      </div>
      {open && <PaneTopLine top="var(--pane-header)" />}
      {open &&
        (thread ? (
          <div ref={threadBox} data-swipe-close className="split-scroll lg:col-start-2 lg:h-full lg:overflow-y-auto lg:border-l">
            <ThreadView
              key={thread.post.id}
              data={thread}
              onClose={() => close()}
              onChannel={() =>
                void router.navigate({
                  ...channelLink(thread.channel.name),
                  search: { at: thread.post.id },
                  hash: `m${thread.post.id}`,
                })
              }
              back={{ label: name, go: () => close(), phoneOnly: true }}
            />
          </div>
        ) : (
          <Empty>
            That post is gone.{' '}
            <button type="button" className="text-primary hover:underline" onClick={() => close()}>
              Back
            </button>
          </Empty>
        ))}
    </div>
  )
}
