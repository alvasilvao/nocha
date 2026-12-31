// A thread beside a page, in the note pane's place (?side=thread:<post id>, lib/ask-note.ts): one with an agent about the
// page's note, new or going on (one of that agent's DM's, opened here), or that of a message a link in a text goes to
// (hooks/use-open-note.ts openNochaLink), at `reveal`. Over the note on a phone. The root layout loads it.
import { useLoaderData, useMatch, useRouter } from '@tanstack/react-router'
import { useRef } from 'react'
import { ThreadView } from '#/components/Thread'
import { NotHere } from '#/components/PageNotice'
import { NewThread } from '#/components/threads/NewThread'
import type { ThreadPage } from '#/functions/threads'
import { useAssistant } from '#/hooks/use-assistant'
import { useEscCloses } from '#/hooks/use-esc-closes'
import { SIDE_PANE_ATTR } from '#/hooks/use-open-note'
import { useSwipeToClose } from '#/hooks/use-swipe-to-close'
import { openThreadBeside } from '#/lib/ask-note'
import { DM_CHANNEL } from '#/lib/dm'
import { projectChannel } from '#/lib/projects'
import { closeSide } from '#/lib/note-list'
import { leavingBy } from '#/lib/page-transition'

export function ThreadSidePane({ isNew, thread, away, reveal }: { isNew: boolean; thread: ThreadPage | null; away?: boolean; reveal?: string }) {
  const router = useRouter()
  const about = useMatch({ from: '/notes/$', shouldThrow: false, select: (m) => (m.loaderData ? { id: m.loaderData.id, title: m.loaderData.title } : undefined) })
  const assistant = useAssistant()
  const projects = useLoaderData({ from: '__root__', select: (d) => d.projects })
  const channel = about && projectChannel(projects ?? [], about.id)
  const close = (by: 'arrow' | 'swipe' = 'arrow') => {
    leavingBy(by)
    closeSide(router)
  }
  const back = { label: about?.title ?? 'Back', go: () => close(), phoneOnly: true }
  const box = useRef<HTMLElement>(null)
  useSwipeToClose(box, () => close('swipe'))
  useEscCloses({ box, close })
  return (
    <aside
      ref={box}
      {...{ [SIDE_PANE_ATTR]: '' }}
      data-swipe-close
      aria-label="Thread beside the page"
      className="split-scroll overflow-y-auto bg-background max-lg:absolute max-lg:inset-0 max-lg:z-50 lg:col-start-2 lg:h-full lg:[--pane-header:var(--page-head)] lg:border-l"
    >
      {isNew ? (
        <NewThread
          key={about?.id}
          channel={channel || DM_CHANNEL}
          who={assistant}
          about={about}
          onClose={() => close()}
          onAsked={(id) => openThreadBeside(router, id)}
          back={back}
        />
      ) : thread ? (
        <ThreadView
          key={thread.post.id}
          data={thread}
          onClose={() => close()}
          back={back}
          reveal={reveal}
        />
      ) : (
        <NotHere what="thread" away={away} onClose={() => close()} />
      )}
    </aside>
  )
}
