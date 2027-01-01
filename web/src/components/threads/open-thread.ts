import { spaceKey } from '#/lib/space'
import { useRouter } from '@tanstack/react-router'
import { openThread } from '#/lib/overlay'

/** A quote waiting for the reply box of a thread (from an item's 💬), by post id. */
export const quoteKey = (postId: number) => spaceKey(`nocha:thread-quote:${postId}`)

/** Opens a post's thread; with `item` (an item's heading), quoted in the reply box. */
export function useOpenThread(channelName: string, from?: 'catch-up') {
  const router = useRouter()
  return (postId: number, item?: string) => {
    if (item) sessionStorage.setItem(quoteKey(postId), item)
    openThread(router, channelName, postId, from)
  }
}
