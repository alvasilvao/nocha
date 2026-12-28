import { unreadNow } from '#/lib/outbox'
import type { useOutbox } from '#/lib/outbox'

/** How many channels have new posts, muted ones left out: Catch up's cards, counting what was just marked before it's sent. */
export const withNews = (channels: { id: string; unread: number; muted: boolean }[], queued: ReturnType<typeof useOutbox>) =>
  channels.filter((c) => !c.muted && unreadNow(c.id, c.unread, queued) > 0).length
