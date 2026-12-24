import { useRouter } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { hidePreview } from '#/functions/messages'
import type { LinkPreview } from '#/functions/messages'
import { failed } from '#/lib/notice'

/**
 * A link's preview (server/link-previews.server.ts): its site, title, a line about it and its
 * picture. The picture loads from that site, without a Referer, as images in
 * posts do; one that fails to load just goes. Its ✕ takes the card off this post (Undo in a toast).
 */
export function LinkCard({ p, messageId }: { p: LinkPreview; messageId: number }) {
  const router = useRouter()
  const [broken, setBroken] = useState(false)
  const [hidden, setHidden] = useState(false)
  const hide = async (on: boolean) => {
    setHidden(on)
    try {
      await hidePreview({ data: { messageId, url: p.url, hidden: on } })
      if (on) toast('Preview removed', { action: { label: 'Undo', onClick: () => void hide(false) } })
      await router.invalidate()
    } catch (e) {
      setHidden(!on)
      failed(e)
    }
  }
  if (hidden) return null
  return (
    <div className="flex max-w-xl items-start gap-1">
      <a
        href={p.url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-w-0 flex-1 gap-3 rounded-r-md border-l-4 border-border py-0.5 pl-3 no-underline hover:border-muted-foreground/50"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-xs font-medium text-muted-foreground">{p.site}</span>
          <span className="line-clamp-2 text-sm leading-snug font-semibold text-primary">{p.title}</span>
          {p.description && <span className="line-clamp-2 text-sm leading-snug text-muted-foreground">{p.description}</span>}
        </span>
        {p.image && !broken && (
          <img
            src={p.image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className="h-16 w-auto max-w-[40%] min-w-16 shrink-0 self-center rounded-md border object-cover md:h-20 md:min-w-20"
          />
        )}
      </a>
      <button
        type="button"
        onClick={() => void hide(true)}
        title="Remove preview"
        aria-label={`Remove preview of ${p.title}`}
        className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
